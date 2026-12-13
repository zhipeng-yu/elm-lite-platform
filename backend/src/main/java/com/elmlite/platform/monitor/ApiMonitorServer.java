package com.elmlite.platform.monitor;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import java.io.IOException;
import java.io.InputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

public final class ApiMonitorServer implements AutoCloseable {
    private static final Logger log = LoggerFactory.getLogger(ApiMonitorServer.class);
    private final ApiMetrics metrics;
    private final ObjectMapper mapper;
    private final int port;
    private ScheduledExecutorService scheduler;
    private ExecutorService workers;
    private HttpServer server;
    private byte[] html;

    public ApiMonitorServer(ApiMetrics metrics, ObjectMapper mapper, int port) {
        if (port < 0 || port > 65535) throw new IllegalArgumentException("Invalid monitor port");
        this.metrics = metrics;
        this.mapper = mapper;
        this.port = port;
    }

    public synchronized void start() {
        if (scheduler != null) return;
        scheduler = Executors.newSingleThreadScheduledExecutor(task -> {
            Thread thread = new Thread(task, "api-monitor-tick");
            thread.setDaemon(true);
            return thread;
        });
        scheduler.scheduleAtFixedRate(() -> {
            try { metrics.tick(); } catch (RuntimeException ex) { log.warn("API monitor tick failed", ex); }
        }, 1, 1, TimeUnit.SECONDS);
        try (InputStream input = ApiMonitorServer.class.getResourceAsStream("/api-monitor.html")) {
            if (input == null) throw new IOException("Missing api-monitor.html");
            html = input.readAllBytes();
            workers = Executors.newFixedThreadPool(2, task -> {
                Thread thread = new Thread(task, "api-monitor-http");
                thread.setDaemon(true);
                return thread;
            });
            server = HttpServer.create(new InetSocketAddress(InetAddress.getByName("127.0.0.1"), port), 16);
            server.createContext("/apistat", this::handle);
            server.setExecutor(workers);
            server.start();
            log.info("API monitor: http://127.0.0.1:{}/apistat", server.getAddress().getPort());
        } catch (IOException | RuntimeException ex) {
            if (server != null) {
                try { server.stop(0); } catch (RuntimeException ignored) { }
                server = null;
            }
            if (workers != null) { workers.shutdownNow(); workers = null; }
            log.error("API monitor dashboard failed to start; business service continues", ex);
        }
    }

    public synchronized int getPort() { return server == null ? -1 : server.getAddress().getPort(); }

    private void handle(HttpExchange exchange) throws IOException {
        try {
            exchange.getResponseHeaders().set("Cache-Control", "no-store");
            exchange.getResponseHeaders().set("X-Content-Type-Options", "nosniff");
            exchange.getResponseHeaders().set("Content-Security-Policy",
                    "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'");
            if (!"GET".equals(exchange.getRequestMethod())) {
                respond(exchange, 405, "text/plain; charset=utf-8", "Method not allowed".getBytes(StandardCharsets.UTF_8));
                return;
            }
            String path = exchange.getRequestURI().getPath();
            if ("/apistat".equals(path)) {
                respond(exchange, 200, "text/html; charset=utf-8", html);
            } else if ("/apistat/data".equals(path)) {
                respond(exchange, 200, "application/json; charset=utf-8", mapper.writeValueAsBytes(metrics.snapshot()));
            } else {
                respond(exchange, 404, "text/plain; charset=utf-8", "Not found".getBytes(StandardCharsets.UTF_8));
            }
        } finally {
            exchange.close();
        }
    }

    private static void respond(HttpExchange exchange, int status, String contentType, byte[] content) throws IOException {
        exchange.getResponseHeaders().set("Content-Type", contentType);
        exchange.sendResponseHeaders(status, content.length);
        exchange.getResponseBody().write(content);
    }

    @Override
    public synchronized void close() {
        if (server != null) { server.stop(0); server = null; }
        if (workers != null) { workers.shutdownNow(); workers = null; }
        if (scheduler != null) { scheduler.shutdownNow(); scheduler = null; }
    }
}

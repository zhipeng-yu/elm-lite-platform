package com.elmlite.platform.monitor;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Clock;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;

class ApiMonitorServerTest {
    @Test
    void servesDashboardAndDataOnLoopbackAndCloses() throws Exception {
        var metrics = new ApiMetrics(Clock.systemUTC(), 2, List.of(new TpsAlertRule(2)), List.of());
        metrics.record("GET", "/api/v1/shops/{id}", 200, 1_000_000);
        var server = new ApiMonitorServer(metrics, new ObjectMapper(), 0);
        try {
            server.start();
            int port = server.getPort();
            assertTrue(port > 0);
            server.start();
            assertEquals(port, server.getPort());
            HttpClient client = HttpClient.newHttpClient();
            var page = client.send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/apistat")).GET().build(), HttpResponse.BodyHandlers.ofString());
            assertEquals(200, page.statusCode());
            assertTrue(page.body().contains("API 接口监控"));
            assertTrue(page.headers().firstValue("content-type").orElse("").contains("text/html"));
            var data = client.send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/apistat/data")).GET().build(), HttpResponse.BodyHandlers.ofString());
            assertEquals(200, data.statusCode());
            assertEquals("/api/v1/shops/{id}", new ObjectMapper().readTree(data.body()).path("endpoints").get(0).path("path").asText());
            assertEquals("no-store", data.headers().firstValue("cache-control").orElse(""));
            var missing = client.send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/apistat/other")).GET().build(), HttpResponse.BodyHandlers.ofString());
            assertEquals(404, missing.statusCode());
            var wrongMethod = client.send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/apistat")).POST(HttpRequest.BodyPublishers.noBody()).build(), HttpResponse.BodyHandlers.ofString());
            assertEquals(405, wrongMethod.statusCode());
        } finally { server.close(); }
        assertEquals(-1, server.getPort());
        assertThrows(IllegalArgumentException.class, () -> new ApiMonitorServer(metrics, new ObjectMapper(), -1));
    }
}

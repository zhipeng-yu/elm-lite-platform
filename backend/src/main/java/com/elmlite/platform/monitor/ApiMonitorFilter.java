package com.elmlite.platform.monitor;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.servlet.HandlerMapping;
import java.io.IOException;

public final class ApiMonitorFilter extends OncePerRequestFilter {
    private final ApiMetrics metrics;

    public ApiMonitorFilter(ApiMetrics metrics) { this.metrics = metrics; }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response,
                                    FilterChain chain) throws ServletException, IOException {
        String uri = request.getRequestURI();
        String context = request.getContextPath();
        String path = uri != null && context != null && uri.startsWith(context) ? uri.substring(context.length()) : uri;
        if (path == null || !(path.equals("/api/v1") || path.startsWith("/api/v1/"))) {
            chain.doFilter(request, response);
            return;
        }
        long started = System.nanoTime();
        boolean returned = false;
        try {
            chain.doFilter(request, response);
            returned = true;
        } finally {
            Object mapped = request.getAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE);
            String pattern = mapped == null ? null : mapped.toString();
            try {
                metrics.record(request.getMethod(), pattern, returned ? response.getStatus() : 500,
                        System.nanoTime() - started);
            } catch (RuntimeException ignored) {
                // Metrics must not change the business response.
            }
        }
    }
}

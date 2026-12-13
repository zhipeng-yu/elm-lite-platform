package com.elmlite.platform.monitor;

import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletResponse;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.web.servlet.HandlerMapping;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;

class ApiMonitorFilterTest {
    @Test
    void recordsTemplateNotRawIdentifiersOrQueryAndIgnoresOtherPaths() throws Exception {
        var clock = new ApiMetricsTest.MutableClock(100);
        var metrics = new ApiMetrics(clock, 100, List.of(), List.of());
        var filter = new ApiMonitorFilter(metrics);
        var request = new MockHttpServletRequest("GET", "/api/v1/shops/123");
        request.setQueryString("password=fake_secret");
        request.setAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE, "/api/v1/shops/{id}");
        filter.doFilter(request, new MockHttpServletResponse(),
                (req, response) -> ((HttpServletResponse) response).setStatus(503));
        filter.doFilter(new MockHttpServletRequest("GET", "/images/logo.png"), new MockHttpServletResponse(), (a, b) -> { });
        var snapshot = metrics.snapshot();
        assertEquals(1, snapshot.endpoints().size());
        assertEquals("/api/v1/shops/{id}", snapshot.endpoints().get(0).path());
        assertEquals(1, snapshot.endpoints().get(0).errors());
        assertFalse(snapshot.toString().contains("fake_secret"));
        assertFalse(snapshot.toString().contains("shops/123"));
    }

    @Test
    void unhandledOrFailedRequestsAreCountedWithoutRawPath() throws Exception {
        var metrics = new ApiMetrics(new ApiMetricsTest.MutableClock(100), 100, List.of(), List.of());
        var filter = new ApiMonitorFilter(metrics);
        assertThrows(ServletException.class, () -> filter.doFilter(
                new MockHttpServletRequest("GET", "/api/v1/private/secret"), new MockHttpServletResponse(),
                (a, b) -> { throw new ServletException("synthetic failure"); }));
        assertEquals("<unmatched>", metrics.snapshot().endpoints().get(0).path());
        assertEquals(1, metrics.snapshot().endpoints().get(0).errors());
    }
}

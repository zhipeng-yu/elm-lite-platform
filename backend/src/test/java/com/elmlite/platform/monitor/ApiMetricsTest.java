package com.elmlite.platform.monitor;

import org.junit.jupiter.api.Test;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;
import static org.junit.jupiter.api.Assertions.*;

class ApiMetricsTest {
    @Test
    void aggregatesCompleteSecondsAndAlertsPerEndpointOnlyAboveThreshold() {
        MutableClock clock = new MutableClock(100);
        List<ApiMetrics.Alert> sent = new ArrayList<>();
        ApiMetrics metrics = new ApiMetrics(clock, 2, List.of(new TpsAlertRule(2)), List.of(sent::add));
        metrics.record("GET", "/api/v1/shops/{id}", 200, 1_000_000);
        metrics.record("GET", "/api/v1/shops/{id}", 503, 3_000_000);
        metrics.record("GET", "/api/v1/shops/{id}", 200, 2_000_000);
        metrics.record("POST", "/api/v1/orders", 201, 4_000_000);
        metrics.record("POST", "/api/v1/orders", 400, 4_000_000);
        assertEquals(5, metrics.snapshot().endpoints().stream().mapToLong(ApiMetrics.EndpointSummary::totalRequests).sum());
        assertEquals(0, sent.size());
        clock.advance(1); metrics.tick();
        ApiMetrics.Snapshot snapshot = metrics.snapshot();
        assertEquals(5, snapshot.lastSecondTps());
        assertEquals(1, snapshot.alerts().size());
        assertEquals(1, sent.size());
        assertEquals("/api/v1/shops/{id}", sent.get(0).path());
        assertEquals(3, sent.get(0).observed());
        var endpoint = snapshot.endpoints().stream().filter(e -> e.path().contains("shops")).findFirst().orElseThrow();
        assertEquals(3, endpoint.totalRequests());
        assertEquals(1, endpoint.errors());
        assertEquals(3, endpoint.lastSecondTps());
        assertEquals(2.0, endpoint.averageMillis(), 0.001);
    }

    @Test
    void idleGapsDoNotRepeatAlertsAndHistoryIsBounded() {
        MutableClock clock = new MutableClock(200);
        List<ApiMetrics.Alert> sent = new ArrayList<>();
        ApiMetrics metrics = new ApiMetrics(clock, 0, List.of(new TpsAlertRule(0)), List.of(sent::add));
        metrics.record("GET", "/api/v1/shops", 200, 10);
        clock.advance(1); metrics.tick();
        clock.advance(1000); ApiMetrics.Snapshot snapshot = metrics.snapshot();
        assertEquals(1, sent.size());
        assertEquals(0, snapshot.lastSecondTps());
        assertEquals(0, snapshot.endpoints().get(0).lastSecondTps());
        assertEquals(60, snapshot.history().size());
        assertTrue(snapshot.history().stream().allMatch(point -> point.requests() == 0));
    }

    @Test
    void concurrentUpdatesAndEndpointLimitAreSafe() throws Exception {
        MutableClock clock = new MutableClock(300);
        ApiMetrics metrics = new ApiMetrics(clock, 100, List.of(new TpsAlertRule(100)), List.of());
        try (var pool = Executors.newFixedThreadPool(8)) {
            var futures = new ArrayList<java.util.concurrent.Future<?>>();
            for (int i = 0; i < 8; i++) futures.add(pool.submit(() -> {
                for (int n = 0; n < 2000; n++) metrics.record("GET", "/api/v1/shops/{id}", 200, 0);
            }));
            for (var future : futures) future.get(15, TimeUnit.SECONDS);
        }
        for (int i = 0; i < 300; i++) metrics.record("OTHER_METHOD", "/api/v1/route-" + i, 200, 0);
        clock.advance(1);
        var snapshot = metrics.snapshot();
        assertEquals(16_300, snapshot.lastSecondTps());
        assertEquals(256, snapshot.endpoints().size());
        assertEquals(16_300, snapshot.endpoints().stream().mapToLong(ApiMetrics.EndpointSummary::totalRequests).sum());
        assertTrue(snapshot.endpoints().stream().anyMatch(e -> e.path().equals("<other>")));
    }

    @Test
    void brokenRulesAndChannelsDoNotBreakRecording() {
        MutableClock clock = new MutableClock(400);
        List<ApiMetrics.Alert> sent = new ArrayList<>();
        AlertRule broken = window -> { throw new IllegalStateException("rule error"); };
        AlertChannel brokenChannel = alert -> { throw new IllegalStateException("channel error"); };
        ApiMetrics metrics = new ApiMetrics(clock, 0, List.of(broken, new TpsAlertRule(0)), List.of(brokenChannel, sent::add));
        metrics.record("GET", "/api/v1/shops", 200, -1);
        clock.advance(1); metrics.tick();
        assertEquals(1, sent.size());
        assertEquals(0.0, metrics.snapshot().endpoints().get(0).averageMillis());
        assertThrows(IllegalArgumentException.class, () -> new TpsAlertRule(-1));
        assertThrows(IllegalArgumentException.class, () -> new ApiMetrics(clock, -1, List.of(), List.of()));
    }

    static final class MutableClock extends Clock {
        private final AtomicLong seconds;
        MutableClock(long second) { seconds = new AtomicLong(second); }
        void advance(long amount) { seconds.addAndGet(amount); }
        @Override public ZoneId getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(ZoneId zone) { return this; }
        @Override public Instant instant() { return Instant.ofEpochSecond(seconds.get()); }
    }
}

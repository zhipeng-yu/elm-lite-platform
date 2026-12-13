package com.elmlite.platform.monitor;

import java.time.Clock;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

public final class ApiMetrics {
    private static final int MAX_ENDPOINTS = 256;
    private static final int HISTORY_LIMIT = 60;
    private static final int ALERT_LIMIT = 50;
    private static final Set<String> METHODS = Set.of("GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS");
    private static final Key OVERFLOW = new Key("OTHER", "<other>");

    private final Clock clock;
    private final long threshold;
    private final List<AlertRule> rules;
    private final List<AlertChannel> channels;
    private final Map<Key, Counter> counters = new LinkedHashMap<>();
    private final Deque<SecondPoint> history = new ArrayDeque<>();
    private final Deque<Alert> alerts = new ArrayDeque<>();
    private long second;
    private long currentRequests;
    private long lastRequests;

    public ApiMetrics(Clock clock, long threshold, List<AlertRule> rules, List<AlertChannel> channels) {
        this.clock = Objects.requireNonNull(clock);
        if (threshold < 0) throw new IllegalArgumentException("TPS threshold must not be negative");
        this.threshold = threshold;
        this.rules = List.copyOf(rules);
        this.channels = List.copyOf(channels);
        this.second = clock.instant().getEpochSecond();
    }

    public void record(String method, String pattern, int status, long durationNanos) {
        List<Alert> pending;
        synchronized (this) {
            pending = rotate(clock.instant().getEpochSecond());
            String normalizedMethod = METHODS.contains(method) ? method : "OTHER";
            String normalizedPath = pattern == null || !pattern.startsWith("/api/v1/") ? "<unmatched>" : pattern;
            Key key = new Key(normalizedMethod, normalizedPath);
            if (!counters.containsKey(key) && counters.size() >= MAX_ENDPOINTS - 1) key = OVERFLOW;
            Counter counter = counters.computeIfAbsent(key, ignored -> new Counter());
            counter.total++;
            counter.current++;
            if (status >= 500) counter.errors++;
            counter.totalMillis += Math.max(0, durationNanos) / 1_000_000.0;
            currentRequests++;
        }
        publish(pending);
    }

    public void tick() {
        List<Alert> pending;
        synchronized (this) { pending = rotate(clock.instant().getEpochSecond()); }
        publish(pending);
    }

    public Snapshot snapshot() {
        List<Alert> pending;
        Snapshot snapshot;
        synchronized (this) {
            pending = rotate(clock.instant().getEpochSecond());
            List<EndpointSummary> endpoints = counters.entrySet().stream()
                    .map(entry -> new EndpointSummary(entry.getKey().method(), entry.getKey().path(),
                            entry.getValue().total, entry.getValue().errors,
                            entry.getValue().total == 0 ? 0 : entry.getValue().totalMillis / entry.getValue().total,
                            entry.getValue().last))
                    .sorted(Comparator.comparingLong(EndpointSummary::totalRequests).reversed()
                            .thenComparing(EndpointSummary::path).thenComparing(EndpointSummary::method))
                    .toList();
            snapshot = new Snapshot(second, threshold, lastRequests, endpoints, List.copyOf(history), List.copyOf(alerts));
        }
        publish(pending);
        return snapshot;
    }

    // Called under the monitor lock; one entry represents one completed wall-clock second.
    private List<Alert> rotate(long now) {
        if (now <= second) return List.of();
        long gap = now - second;
        List<EndpointWindow> windows = new ArrayList<>();
        for (Map.Entry<Key, Counter> entry : counters.entrySet()) {
            Counter value = entry.getValue();
            value.last = value.current;
            if (value.current > 0) windows.add(new EndpointWindow(entry.getKey().method(), entry.getKey().path(), value.current));
            value.current = 0;
        }
        Window window = new Window(second, currentRequests, List.copyOf(windows));
        List<Alert> pending = new ArrayList<>();
        for (AlertRule rule : rules) {
            try { pending.addAll(rule.evaluate(window)); } catch (RuntimeException ignored) { /* Keep requests running. */ }
        }
        for (Alert alert : pending) push(alerts, alert, ALERT_LIMIT);
        push(history, new SecondPoint(second, currentRequests), HISTORY_LIMIT);
        lastRequests = currentRequests;
        currentRequests = 0;
        if (gap > 1) {
            for (Counter value : counters.values()) value.last = 0;
            lastRequests = 0;
            for (long tick = Math.max(second + 1, now - HISTORY_LIMIT); tick < now; tick++) {
                push(history, new SecondPoint(tick, 0), HISTORY_LIMIT);
            }
        }
        second = now;
        return List.copyOf(pending);
    }

    private static <T> void push(Deque<T> queue, T value, int limit) {
        if (queue.size() == limit) queue.removeFirst();
        queue.addLast(value);
    }

    private void publish(List<Alert> pending) {
        for (Alert alert : pending) for (AlertChannel channel : channels) {
            try { channel.send(alert); } catch (RuntimeException ignored) { /* One channel cannot break an API call. */ }
        }
    }

    private record Key(String method, String path) { }
    private static final class Counter { long total, errors, current, last; double totalMillis; }
    public record EndpointWindow(String method, String path, long requests) { }
    public record Window(long epochSecond, long totalRequests, List<EndpointWindow> endpoints) { }
    public record Alert(long epochSecond, String rule, String method, String path, long observed, long threshold) { }
    public record SecondPoint(long epochSecond, long requests) { }
    public record EndpointSummary(String method, String path, long totalRequests, long errors,
                                  double averageMillis, long lastSecondTps) { }
    public record Snapshot(long epochSecond, long threshold, long lastSecondTps,
                           List<EndpointSummary> endpoints, List<SecondPoint> history, List<Alert> alerts) { }
}

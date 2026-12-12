package com.elmlite.platform.monitor;

import java.util.List;

public final class TpsAlertRule implements AlertRule {
    private final long threshold;

    public TpsAlertRule(long threshold) {
        if (threshold < 0) throw new IllegalArgumentException("TPS threshold must not be negative");
        this.threshold = threshold;
    }

    @Override
    public List<ApiMetrics.Alert> evaluate(ApiMetrics.Window window) {
        return window.endpoints().stream().filter(item -> item.requests() > threshold)
                .map(item -> new ApiMetrics.Alert(window.epochSecond(), "TPS", item.method(),
                        item.path(), item.requests(), threshold)).toList();
    }
}

package com.elmlite.platform.monitor;

@FunctionalInterface
public interface AlertChannel {
    void send(ApiMetrics.Alert alert);
}

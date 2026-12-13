package com.elmlite.platform.monitor;

import java.util.List;

@FunctionalInterface
public interface AlertRule {
    List<ApiMetrics.Alert> evaluate(ApiMetrics.Window window);
}

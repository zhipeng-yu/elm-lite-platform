package com.elmlite.platform.monitor;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

public final class LogAlertChannel implements AlertChannel {
    private static final Logger log = LoggerFactory.getLogger(LogAlertChannel.class);

    @Override
    public void send(ApiMetrics.Alert alert) {
        log.warn("API alert: rule={} method={} path={} tps={} threshold={} epochSecond={}",
                alert.rule(), alert.method(), alert.path(), alert.observed(), alert.threshold(), alert.epochSecond());
    }
}

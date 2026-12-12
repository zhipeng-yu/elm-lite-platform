package com.elmlite.platform.monitor;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.Ordered;
import java.time.Clock;
import java.util.List;

@Configuration(proxyBeanMethods = false)
@ConditionalOnProperty(prefix = "api.monitor", name = "enabled", havingValue = "true", matchIfMissing = true)
public class ApiMonitorConfiguration {
    @Bean
    ApiMetrics apiMetrics(@Value("${api.monitor.tps-threshold:${API_MONITOR_TPS_THRESHOLD:100}}") long threshold) {
        return new ApiMetrics(Clock.systemUTC(), threshold,
                List.of(new TpsAlertRule(threshold)), List.of(new LogAlertChannel()));
    }

    @Bean
    FilterRegistrationBean<ApiMonitorFilter> apiMonitorFilter(ApiMetrics metrics) {
        FilterRegistrationBean<ApiMonitorFilter> registration = new FilterRegistrationBean<>();
        registration.setFilter(new ApiMonitorFilter(metrics));
        registration.setOrder(Ordered.HIGHEST_PRECEDENCE);
        return registration;
    }

    @Bean(initMethod = "start", destroyMethod = "close")
    ApiMonitorServer apiMonitorServer(ApiMetrics metrics, ObjectMapper mapper,
                                      @Value("${api.monitor.port:${API_MONITOR_PORT:8888}}") int port) {
        return new ApiMonitorServer(metrics, mapper, port);
    }
}

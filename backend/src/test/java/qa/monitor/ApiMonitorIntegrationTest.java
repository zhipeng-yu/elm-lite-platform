package qa.monitor;

import com.elmlite.platform.ElmLiteApplication;
import com.elmlite.platform.monitor.ApiMetrics;
import com.elmlite.platform.monitor.ApiMonitorServer;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest(classes = ElmLiteApplication.class, webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {"api.monitor.enabled=true", "api.monitor.port=0", "api.monitor.tps-threshold=2", "server.address=127.0.0.1"})
@Import(ApiMonitorIntegrationTest.ProbeConfiguration.class)
class ApiMonitorIntegrationTest {
    @LocalServerPort int port;
    @Autowired ApiMetrics metrics;
    @Autowired ApiMonitorServer monitor;

    @Test
    void countsRealServletAndSecurityRequestsWithoutExposingRawInputs() throws Exception {
        HttpClient client = HttpClient.newHttpClient();
        var publicResponse = client.send(HttpRequest.newBuilder(URI.create(
                "http://127.0.0.1:" + port + "/api/v1/shops/monitor-probe/123?password=fake_secret")).GET().build(),
                HttpResponse.BodyHandlers.ofString());
        assertEquals(200, publicResponse.statusCode());
        var denied = client.send(HttpRequest.newBuilder(URI.create(
                "http://127.0.0.1:" + port + "/api/v1/users/me?token=fake_token")).GET().build(),
                HttpResponse.BodyHandlers.ofString());
        assertEquals(401, denied.statusCode());
        ApiMetrics.Snapshot snapshot = metrics.snapshot();
        for (int attempt = 0; attempt < 100 && snapshot.endpoints().size() < 2; attempt++) {
            Thread.sleep(20);
            snapshot = metrics.snapshot();
        }
        assertTrue(snapshot.endpoints().stream().anyMatch(e -> e.path().equals("/api/v1/shops/monitor-probe/{id}")));
        assertTrue(snapshot.endpoints().stream().anyMatch(e -> e.path().equals("<unmatched>")));
        assertFalse(snapshot.toString().contains("fake_secret"));
        assertFalse(snapshot.toString().contains("fake_token"));
        assertFalse(snapshot.toString().contains("monitor-probe/123"));
        assertTrue(monitor.getPort() > 0);
        var page = client.send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + monitor.getPort() + "/apistat")).GET().build(),
                HttpResponse.BodyHandlers.ofString());
        assertEquals(200, page.statusCode());
        assertTrue(page.body().contains("API 接口监控"));
    }

    @TestConfiguration(proxyBeanMethods = false)
    static class ProbeConfiguration {
        @Bean ProbeController probeController() { return new ProbeController(); }
    }

    @RestController
    static class ProbeController {
        @GetMapping("/api/v1/shops/monitor-probe/{id}")
        String probe() { return "ok"; }
    }
}

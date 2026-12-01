package id.trinsic;

import id.trinsic.api.SessionsApi;

import io.github.cdimascio.dotenv.DotenvBuilder;
import io.javalin.Javalin;
import io.javalin.http.staticfiles.Location;

import java.nio.file.Paths;
import java.io.File;
import java.util.Map;
import java.util.UUID;

public class Main {
    public static void main(String[] args) {
        var dotenv = new DotenvBuilder().ignoreIfMissing().load();
        var authToken = dotenv.get("TRINSIC_ACCESS_TOKEN");
        var verificationProfileId = UUID.fromString(dotenv.get("TRINSIC_VERIFICATION_PROFILE_ID"));

        if (authToken == null) {
            System.err.println("TRINSIC_ACCESS_TOKEN is not set");
            System.exit(1);
        }

        var apiClient = new ApiClient();

        // For EU data residency, set TRINSIC_API_BASE_URL to https://api.eu.trinsic.id.
        String baseUrl = dotenv.get("TRINSIC_API_BASE_URL");
        if (baseUrl != null && !baseUrl.isBlank()) {
            apiClient.updateBaseUri(baseUrl.trim().replaceAll("/+$", ""));
        }

        apiClient.setRequestInterceptor(interceptor -> {
            interceptor.setHeader("Authorization", "Bearer " + authToken);
        });

        var session = new SessionsApi(apiClient);


        var app = Javalin.create(javalinConfig -> {
    
            javalinConfig.jsonMapper(new id.trinsic.CustomJacksonMapper());
        });

        String baseDir = new File(StaticFileMiddleware.class.getProtectionDomain()
            .getCodeSource()
            .getLocation()
            .getPath())
            .getParentFile()
            .getAbsolutePath();

        String staticDir = Paths.get(baseDir, "../../../../ui-web/samples/dist")
            .normalize()
            .toAbsolutePath()
            .toString();

        

        // Global handler for Trinsic API errors
        app.exception(ApiException.class, (e, ctx) -> {
            e.printStackTrace();
            int status = e.getCode();
            String message = e.getMessage();

            // Optional: parse e.getResponseBody() if available and JSON
            ctx.status(status);
            ctx.json(Map.of(
                    "message", "Request failed: check logs for details.",
                    "error", message
            ));
        });

        // Optional: generic fallback
        app.exception(Exception.class, (e, ctx) -> {
            e.printStackTrace(); // or use logger
            ctx.status(500).json(Map.of(
                    "message", "Unexpected server error",
                    "error", e.getMessage()
            ));
        });

        id.trinsic.Shared.SharedRoutes(app, session, verificationProfileId);
        id.trinsic.Hosted.HostedRoutes(app, session, verificationProfileId);
        id.trinsic.Direct.DirectRoutes(app, session, verificationProfileId);
            
        app.get("/*", new StaticFileMiddleware(staticDir));

        int port = Integer.parseInt(dotenv.get("PORT", "3000"));
        String host = dotenv.get("SAMPLE_HOST");
        if (host == null) {
            app.start(port);
        } else {
            app.start(host, port);
        }
    }
}

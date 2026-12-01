using System.Net;
using Microsoft.AspNetCore.Rewrite;
using Sample;
using Trinsic.Api.Api;
using Trinsic.Api.Client;

DotNetEnv.Env.NoClobber().Load();

var builder = WebApplication.CreateBuilder(new WebApplicationOptions()
{
    Args = args,
    WebRootPath = Path.Combine(Directory.GetCurrentDirectory(), "../../../../ui-web/samples/dist")
});
builder.WebHost.ConfigureKestrel(serverOptions =>
{
    var port = builder.Configuration.GetValue("PORT", 3000);
    var host = builder.Configuration["SAMPLE_HOST"];
    if (host == null)
    {
        serverOptions.ListenAnyIP(port);
    }
    else
    {
        serverOptions.Listen(IPAddress.Parse(host), port);
    }
});
builder.Services.AddHttpClient<ISessionsApi, SessionsApi>(httpClient =>
    new SessionsApi(httpClient, new Configuration
    {
        AccessToken = EnvironmentHelper.GetAuthTokenOrThrow(),
        // Set TRINSIC_API_BASE_URL=https://api.eu.trinsic.id for an EU profile.
        BasePath = Environment.GetEnvironmentVariable("TRINSIC_API_BASE_URL") ?? "https://api.trinsic.id"
    }));

var app = builder.Build();
app.UseMiddleware<JsonExceptionMiddleware>();
app.MapSharedRoutes();
app.MapHostedProviderSessionRoutes();
app.MapDirectProviderSessionRoutes();

//Serve web sdk
app.UseRewriter(new RewriteOptions()
    .Add(new HtmlFallbackRewriteRule()));
app.UseStaticFiles();

app.Run();

const backends = {
  typescript: { command: "node -r ts-node/register src/index.ts", port: 3100 },
  go: { command: "go run .", port: 3102 },
  ruby: {
    command: 'BUNDLE_PATH="${BUNDLE_PATH:-vendor/bundle}" BUNDLE_DISABLE_SHARED_GEMS=true bundle exec ruby app.rb',
    port: 3104,
  },
  python: { command: ".venv/bin/python main.py", port: 3106 },
  java: { command: "mvn -q exec:java", port: 3108 },
  csharp: { command: "dotnet run --no-launch-profile --project Sample.csproj", port: 3110, directory: "Sample/" },
};

export const backend = process.env.SAMPLE_E2E_BACKEND ?? "typescript";
if (!Object.hasOwn(backends, backend)) {
  throw new Error(`Unknown sample backend "${backend}". Choose ${Object.keys(backends).join(", ")}.`);
}

export const { command, port, directory = "" } = backends[backend];
export const sampleOrigin = `http://127.0.0.1:${port}`;
export const mockOrigin = `http://127.0.0.1:${port + 1}`;

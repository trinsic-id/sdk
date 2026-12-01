# Web UI SDK Sample

This simple application demonstrates how to set up the Trinsic SDK to start verification flows and read their results. It consumes endpoints from the API samples to launch verification flows through top-level redirects. It also demonstrates direct flows for a specific digital identity provider.

## Dependencies

- [Trinsic](https://trinsic.id): Our UI SDK library that makes it easy to start accepting digital IDs in your application
- [Vite](https://vitejs.dev/): A build tool and web server that aims to provide a faster and leaner development experience for web projects

## Setup

Run `npm ci` and `npm run build` in this directory to build the sample against the Web UI SDK in this checkout.

To launch a verification, run one of the API sample servers. The server serves these pages and handles session creation and result collection. Follow the [TypeScript sample setup](../../api-typescript/samples/server/README.md) to configure credentials and start that server.

## Local browser regression tests

Run these commands from the repository root.

```sh
npm ci
./api-typescript/build-sdk.sh
./api-typescript/build-samples.sh
npm --prefix ui-web/samples ci
npm --prefix ui-web/samples run build
npm --prefix ui-web/samples exec -- playwright install chromium
npm run test:sample-e2e
```

Playwright starts the sample server and serves the built Web UI. The suite
uses local Connect HTTP fixtures and requires no credentials. It covers
provider discovery, Hosted and Direct returns, mobile QR targets, content
refresh, fallback, polling, and result exchange.

TypeScript is the default. Set `SAMPLE_E2E_BACKEND` to select another sample.
Install the backend's toolchain and dependencies after building the Web UI.

| Backend | Setup |
| --- | --- |
| `typescript` | Run the TypeScript SDK and sample builds above. |
| `go` | Install Go. The sample downloads modules when it starts. |
| `ruby` | Run `bundle install` in `api-ruby/samples/server`. |
| `python` | In `api-python/samples/server`, create `.venv` and run `.venv/bin/pip install -r requirements.txt`. |
| `java` | Run `mvn -Dexec.skip=true compile` in `api-java/samples/server`. |
| `csharp` | Run `./api-csharp/build-sdk.sh` and `./api-csharp/build-samples.sh`. |

```sh
SAMPLE_E2E_BACKEND=go npm run test:sample-e2e
```

### Test SDKs built from the checkout

TypeScript and C# use checkout builds by default. The sample setup above
uses published pins for Go, Ruby, Python, and Java. Use the steps below to
test unpublished SDK builds.

Set `SAMPLE_E2E_EXPECT_SDK_VERSION` when running the fixture suite to require
the generated SDK's `X-Trinsic-SDK` version on each API request. Use the same
candidate environment for the live run.

For Go, build the SDK and create a temporary workspace with both modules.

```sh
sdk_checkout="$PWD"
go_sdk_workspace="$(mktemp -d)"
./api-go/build-sdk.sh
(cd "$go_sdk_workspace" && go work init "$sdk_checkout/api-go/samples/server" "$sdk_checkout/api-go/sdk-build")
GOWORK="$go_sdk_workspace/go.work" SAMPLE_E2E_BACKEND=go \
  SAMPLE_E2E_EXPECT_SDK_VERSION="$(./get-version.sh --version-name go)" npm run test:sample-e2e
```

For Python, install the generated wheel in the sample's virtual environment
after installing the sample dependencies.

```sh
./api-python/build-sdk.sh
api-python/samples/server/.venv/bin/python -m pip install --force-reinstall --no-deps \
  api-python/sdk/publish/trinsic_api-*.whl
SAMPLE_E2E_BACKEND=python \
  SAMPLE_E2E_EXPECT_SDK_VERSION="$(./get-version.sh --version-name python)" npm run test:sample-e2e
```

For Java, use Maven 3.9 or later. Publish the checkout JAR to a temporary
Maven repository and select it for both the sample compile and browser run.

```sh
java_sdk_version="$(./get-version.sh --version-name java)"
java_sdk_repository="$(mktemp -d)"
./api-java/build-sdk.sh
(cd api-java/sdk-build && ./gradlew "-Dmaven.repo.local=$java_sdk_repository" publishToMavenLocal)
export MAVEN_ARGS="-Dmaven.repo.local=$java_sdk_repository -Dtrinsic.sdk.groupId=id.trinsic -Dtrinsic.sdk.artifactId=api -Dtrinsic.sdk.version=$java_sdk_version"
(cd api-java/samples/server && mvn -Dexec.skip=true compile)
SAMPLE_E2E_BACKEND=java SAMPLE_E2E_EXPECT_SDK_VERSION="$java_sdk_version" npm run test:sample-e2e
```

For Ruby, install the sample dependencies first. Point a temporary Gemfile
at the unpacked checkout gem and run with the SDK version check enabled.

```sh
(
  set -eu
  ./api-ruby/build-sdk.sh --package-only
  set -- api-ruby/sdk/publish/trinsic_api-*.gem
  test "$#" -eq 1 && test -f "$1" || exit 1
  ruby_candidate="$(mktemp -d)"
  candidate_name="${1##*/}"
  gem unpack "$1" --target "$ruby_candidate"
  cp api-ruby/samples/server/Gemfile.lock "$ruby_candidate/Gemfile.lock"
  sed "s|^gem 'trinsic_api'.*|gem 'trinsic_api', path: ENV.fetch('TRINSIC_RUBY_SDK_PATH')|" \
    api-ruby/samples/server/Gemfile > "$ruby_candidate/Gemfile"
  export BUNDLE_GEMFILE="$ruby_candidate/Gemfile"
  export TRINSIC_RUBY_SDK_PATH="$ruby_candidate/${candidate_name%.gem}"
  bundle lock --local
  SAMPLE_E2E_BACKEND=ruby SAMPLE_E2E_EXPECT_SDK_VERSION="$(./get-version.sh --version-name ruby)" \
    npm run test:sample-e2e
)
```

### Run against Connect

To exercise Connect's actual mock provider pages and backend, use a Test API
token and an internal verification profile with the mock providers enabled.
Register `http://localhost:3000/redirect` as an allowed redirect URL on the
profile's application. Export `TRINSIC_ACCESS_TOKEN` and
`TRINSIC_VERIFICATION_PROFILE_ID` for that profile, `TRINSIC_API_BASE_URL` for
its Connect API, and `SAMPLE_E2E_VERIFY_URL` for its Verify origin. Run the
live suite with the same build. It exercises each online mock through both
the Direct and Hosted sample pages of the selected backend. Each successful
case compares the full identity payload shown by the sample with the Connect
API response. Mock Output also checks the expected normalized and SPID values.

- Go and C# preserve the undeclared `person.gender` and `person.address.state`
  keys. TypeScript, Java, Python, and Ruby omit them. The normalized
  `person.sex` and `person.address.subdivision` fields are checked in all six.
- C# and Python can serialize unset optional fields as null. The comparison
  accounts for those extra nulls and checks every declared value returned by
  Connect, including explicit nulls.
- TypeScript displays the decoded SDK model using JavaScript property names
  and ISO timestamps for calendar dates. The tests account for those formats
  and require read-only response values to survive decoding.

```sh
SAMPLE_E2E_LIVE=1 npm run test:sample-e2e
```

If the Test profile lacks Internal Tester, use the command below to run the
other mocks. This omits its Direct and Hosted cases and the complete provider
catalog comparison.

```sh
SAMPLE_E2E_LIVE=1 npm run test:sample-e2e -- \
  --grep-invert 'Trinsic Internal Tester|Connect recommends the complete online mock catalog'
```

To watch a live run, pass `-- --headed --workers=1` to the command. Run one
live backend at a time because each sample uses the same registered callback.

To reuse the same credentials across checkouts, put the four variables in an
env file outside the repository and load it explicitly.

```sh
SAMPLE_E2E_LIVE=1 node --env-file="$HOME/.config/trinsic/e2e.env" \
  ui-web/samples/node_modules/@playwright/test/cli.js test \
  --config ui-web/samples/e2e/playwright.config.mjs
```

## Support

Any issues, inquiries, and feature requests can be sent to [support@trinsic.id](mailto:support@trinsic.id), or feel free to open a GitHub issue [here](https://github.com/trinsic-id/sdk/issues).

## More Information

- [API Reference](https://docs.trinsic.id/reference)
- [Developer Guide](https://docs.trinsic.id/docs/developer-tools)
- [Our Blog](https://trinsic.id/blog/)
- [Schedule a demo](https://trinsic.id/contact/)

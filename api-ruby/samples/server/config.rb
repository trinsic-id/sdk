require 'trinsic_api'
require 'uri'

TrinsicApi.configure do |config|
  base_url = ENV.fetch('TRINSIC_API_BASE_URL', '').strip
  unless base_url.empty?
    endpoint = URI(base_url)
    config.scheme = endpoint.scheme
    config.host = endpoint.authority
    config.base_path = endpoint.path.sub(%r{/+$}, '')
    config.ignore_operation_servers = true
  end
  config.access_token = ENV['TRINSIC_ACCESS_TOKEN']
end

module TrinsicServices
  SESSIONS = TrinsicApi::SessionsApi.new
end

require 'trinsic_api'
require 'uri'

TrinsicApi.configure do |config|
  if ENV['TRINSIC_API_BASE_URL']
    endpoint = URI(ENV.fetch('TRINSIC_API_BASE_URL'))
    config.scheme = endpoint.scheme
    config.host = endpoint.authority
    config.base_path = endpoint.path
    config.ignore_operation_servers = true
  end
  config.access_token = ENV['TRINSIC_ACCESS_TOKEN']
end

module TrinsicServices
  SESSIONS = TrinsicApi::SessionsApi.new
end

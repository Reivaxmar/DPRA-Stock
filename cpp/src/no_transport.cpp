#include "dpra_market/client.hpp"

namespace dpra {

// Built without libcurl (DPRA_MARKET_WITH_CURL=OFF): pass Options::transport.
HttpResponse curl_transport(const HttpRequest&) {
  throw TransportError("dpra-market was built without libcurl: pass a transport in Options");
}

}  // namespace dpra

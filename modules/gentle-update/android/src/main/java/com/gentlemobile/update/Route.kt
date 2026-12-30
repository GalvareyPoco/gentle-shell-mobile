package com.gentlemobile.update

import java.net.URI
import java.net.URISyntaxException

internal object Route {
  const val MOST = 5
  private val HOSTS = setOf("github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com")

  fun checked(address: URI): URI {
    val port = address.port == -1 || address.port == 443
    if (address.scheme != "https" || address.host !in HOSTS || address.rawUserInfo != null || !port) throw Refused("host")
    return address
  }

  fun next(from: URI, location: String?): URI {
    if (location.isNullOrEmpty()) throw Refused("host")
    val to = try {
      from.resolve(URI(location))
    } catch (_: URISyntaxException) {
      throw Refused("host")
    }
    return checked(to)
  }
}

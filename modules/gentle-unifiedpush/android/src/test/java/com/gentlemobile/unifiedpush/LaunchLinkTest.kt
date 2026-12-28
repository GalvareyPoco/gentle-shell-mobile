package com.gentlemobile.unifiedpush

import org.junit.Assert.assertEquals
import org.junit.Test

class LaunchLinkTest {
  private val launch = LaunchLink()

  @Test fun givesTheLinkThatOpenedTheAppOnce() {
    launch.created("app://live", false)
    assertEquals("app://live", launch.take())
    assertEquals(null, launch.take())
  }

  @Test fun forgetsTheOldLinkOfAScreenAndroidBringsBack() {
    launch.created("app://old", true)
    assertEquals(null, launch.take())
  }

  @Test fun keepsATapThatCameBeforeTheAppCouldListen() {
    launch.created("app://old", true)
    launch.came("app://tapped")
    assertEquals("app://tapped", launch.take())
  }

  @Test fun openingTheAppByItsIconPointsNowhere() {
    launch.created(null, false)
    launch.came(null)
    assertEquals(null, launch.take())
  }

  @Test fun leavesLaterTapsToTheAppThatListens() {
    launch.created(null, false)
    launch.take()
    launch.came("app://tapped")
    assertEquals(null, launch.take())
  }

  @Test fun aNewScreenInTheSameProcessHasItsOwnLink() {
    launch.created(null, false)
    launch.take()
    launch.created("app://again", false)
    assertEquals("app://again", launch.take())
  }
}

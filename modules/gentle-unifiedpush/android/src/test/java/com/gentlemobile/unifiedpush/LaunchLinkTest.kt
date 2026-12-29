package com.gentlemobile.unifiedpush

import android.content.Intent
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

  @Test fun keepsATapThatCameBeforeANewScreenCouldListen() {
    launch.created(null, false)
    launch.take()
    launch.created(null, false)
    launch.came("app://tapped")
    assertEquals("app://tapped", launch.take())
  }

  @Test fun readsTheLinkOfWhatIsOpenedToView() {
    assertEquals("app://live", linkIn(Intent.ACTION_VIEW, "app://live", Intent.FLAG_ACTIVITY_NEW_TASK))
    assertEquals(null, linkIn(Intent.ACTION_MAIN, "app://live", 0))
    assertEquals(null, linkIn(null, null, 0))
  }

  @Test fun openingItAgainFromRecentsPointsNowhere() {
    assertEquals(null, linkIn(Intent.ACTION_VIEW, "app://old", Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY))
  }
}

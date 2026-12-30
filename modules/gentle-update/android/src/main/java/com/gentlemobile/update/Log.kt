package com.gentlemobile.update

import android.util.Log

private const val TAG = "GentleUpdate"
private const val MOST = 300

internal fun namesOf(e: Throwable): String = generateSequence(e) { it.cause }.take(4).joinToString(" < ") { it.javaClass.simpleName.ifEmpty { it.javaClass.name } }

internal fun warn(what: String, e: Throwable) {
  Log.w(TAG, "$what: ${namesOf(e)}")
}

internal fun warn(what: String, said: String) {
  Log.w(TAG, "$what: ${said.replace(Regex("\\s+"), " ").take(MOST)}")
}

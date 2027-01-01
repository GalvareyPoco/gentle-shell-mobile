#include <jni.h>
#include <stdlib.h>
#include <string.h>

#include "gentle_tinyasr.h"

static char *copy_text(JNIEnv *env, jbyteArray bytes) {
  if (bytes == NULL) return NULL;
  jsize length = (*env)->GetArrayLength(env, bytes);
  char *text = calloc((size_t)length + 1, 1);
  if (text != NULL) (*env)->GetByteArrayRegion(env, bytes, 0, length, (jbyte *)text);
  return text;
}

static void put_text(JNIEnv *env, jobjectArray into, jsize at, const char *text) {
  if (text == NULL || (*env)->ExceptionCheck(env)) return;
  jsize length = (jsize)strlen(text);
  jbyteArray bytes = (*env)->NewByteArray(env, length);
  if (bytes == NULL) return;
  (*env)->SetByteArrayRegion(env, bytes, 0, length, (const jbyte *)text);
  (*env)->SetObjectArrayElement(env, into, at, bytes);
}

static jint deliver(JNIEnv *env, gentle_tinyasr_reply reply, jobjectArray into) {
  put_text(env, into, 0, reply.code);
  put_text(env, into, 1, reply.text);
  put_text(env, into, 2, reply.language);
  gentle_tinyasr_free(reply);
  return reply.context;
}

JNIEXPORT jint JNICALL
Java_com_gentlemobile_tinyasr_NativeSpeech_nativeLoad(JNIEnv *env, jobject self, jbyteArray model, jbyteArray vad, jobjectArray reply) {
  (void)self;
  char *model_path = copy_text(env, model);
  char *vad_path = copy_text(env, vad);
  gentle_tinyasr_reply loaded = gentle_tinyasr_load(model_path, vad_path);
  free(model_path);
  free(vad_path);
  return deliver(env, loaded, reply);
}

JNIEXPORT void JNICALL
Java_com_gentlemobile_tinyasr_NativeSpeech_nativeBegin(JNIEnv *env, jobject self, jint context, jobjectArray reply) {
  (void)self;
  deliver(env, gentle_tinyasr_begin(context), reply);
}

JNIEXPORT void JNICALL
Java_com_gentlemobile_tinyasr_NativeSpeech_nativeRun(JNIEnv *env, jobject self, jint context, jbyteArray wav, jbyteArray languages, jobjectArray reply) {
  (void)self;
  char *wav_path = copy_text(env, wav);
  char *languages_by_line = copy_text(env, languages);
  gentle_tinyasr_reply heard = gentle_tinyasr_run(context, wav_path, languages_by_line);
  free(wav_path);
  free(languages_by_line);
  deliver(env, heard, reply);
}

JNIEXPORT void JNICALL
Java_com_gentlemobile_tinyasr_NativeSpeech_stop(JNIEnv *env, jobject self, jint context) {
  (void)env;
  (void)self;
  gentle_tinyasr_stop(context);
}

JNIEXPORT void JNICALL
Java_com_gentlemobile_tinyasr_NativeSpeech_release(JNIEnv *env, jobject self, jint context) {
  (void)env;
  (void)self;
  gentle_tinyasr_release(context);
}

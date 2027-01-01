#ifndef GENTLE_TINYASR_H
#define GENTLE_TINYASR_H

#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct gentle_tinyasr_reply {
  int32_t context;
  char *code;
  char *text;
  char *language;
} gentle_tinyasr_reply;

gentle_tinyasr_reply gentle_tinyasr_load(const char *model_path, const char *vad_path);
gentle_tinyasr_reply gentle_tinyasr_begin(int32_t context);
gentle_tinyasr_reply gentle_tinyasr_run(int32_t context, const char *wav_path, const char *languages_by_line);
void gentle_tinyasr_stop(int32_t context);
void gentle_tinyasr_release(int32_t context);
void gentle_tinyasr_free(gentle_tinyasr_reply reply);

#ifdef __cplusplus
}
#endif

#endif

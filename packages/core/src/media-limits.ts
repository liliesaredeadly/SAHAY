// Nominal capture targets; permit at most 250 ms of container/mux overhead and retain measured values.
export const VIDEO_SECONDS=30;
export const AUDIO_SECONDS=60;
export const MUX_OVERHEAD_SECONDS=.25;
export const VIDEO_DURATION_LIMIT=VIDEO_SECONDS+MUX_OVERHEAD_SECONDS;
export const AUDIO_DURATION_LIMIT=AUDIO_SECONDS+MUX_OVERHEAD_SECONDS;

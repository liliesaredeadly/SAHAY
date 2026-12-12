// Recording targets remain 30/60 seconds. Container timestamps may include at most 250 ms of mux overhead.
// Persist measured durations honestly; keep this contract aligned with media_assets_check in the additive migration.
export {VIDEO_SECONDS,AUDIO_SECONDS,MUX_OVERHEAD_SECONDS,VIDEO_DURATION_LIMIT,AUDIO_DURATION_LIMIT} from '../../packages/core/src/media-limits';

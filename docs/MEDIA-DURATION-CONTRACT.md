# Media duration contract

Video recording targets 30 seconds and voice recording targets 60 seconds. The client, decoder and database accept up to 0.25 seconds of additional container or mux timing. Values beyond 30.25 or 60.25 seconds are rejected.

The worker retains the measured duration exactly. This allowance does not authorize replacing duration metadata with a smaller number or deleting the original source. The bounded processed representation and its original upload remain separate.

The contract is defined in `domains/media/limits.ts` and additive migration `20261212071731_media_duration_contract.sql`. The migration verifies the actual baseline catalog name, `media_assets_check`, before replacing that CHECK. Generated near-limit media is tested through the real `update_processed_media` RPC in isolated PGlite. Local tests do not establish hosted upload or production capacity.

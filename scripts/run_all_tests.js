#!/usr/bin/env node
'use strict';

/**
 * Unified test runner for LoreRelay.
 *
 * Usage:
 *   node scripts/run_all_tests.js           # full suite (same as npm test)
 *   node scripts/run_all_tests.js --validate
 *   node scripts/run_all_tests.js --unit
 *   node scripts/run_all_tests.js --smoke
 *   node scripts/run_all_tests.js --simulation
 *   node scripts/run_all_tests.js --list
 */

const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SCRIPTS = __dirname;
const DEFAULT_TIMEOUT_MS = 60000;
const { SIMULATION_TEST_FILES } = require('./simulation_test_manifest');
const { COMBAT_TEST_GROUPS } = require('./combat_test_manifest');
/** Unit scripts owned by run_simulation_tests.js  Eomit from unit category to avoid double runs. */
const SIMULATION_BATCH_FILES = new Set(SIMULATION_TEST_FILES);

/** @typedef {'validate' | 'unit' | 'smoke' | 'simulation'} TestCategory */

/**
 * Ordered manifest  Ekeep in sync with npm test / CI expectations.
 * validate.js already runs: test_turn_result_pipeline, test_lorebook_python,
 * test_state_patch, test_lorebook (do not list those separately).
 */
/**
 * Compiled `node:test` combat suites, registered as unit entries. Grouped so a
 * failure names the area (`combat:direct-mode`) and `--list` shows the coverage.
 */
const COMBAT_MANIFEST_ENTRIES = COMBAT_TEST_GROUPS.map((group) => ({
    category: 'unit',
    runner: 'node-test',
    file: group.id,
    files: group.files,
    description: group.description,
    timeoutMs: group.timeoutMs,
    consumesCompiledOutput: true,
}));

const MANIFEST = [
    { category: 'unit', file: 'test_narrative_memory.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_narrative_memory_host.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_gameplay_funds_webview.js' },
    { category: 'unit', file: 'test_gm_narrative_display.js' },
    { category: 'unit', file: 'test_story_shell.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_settings_page.js' },
    { category: 'unit', file: 'test_start_screen.js' },
    { category: 'unit', file: 'test_screen_words.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_browser_setup.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_browser_adventure.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_player_lab_decision.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_player_lab_provider.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_qa_lab_evidence.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_ai_lab_article.js' },
    { category: 'unit', file: 'test_connected_player_lab.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_gm_connection.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_gm_connection_host.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_gm_failure_routing.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_authors_note_companion_boundary.js' },
    { category: 'unit', file: 'test_utterance_scope.js' },
    { category: 'unit', file: 'test_narrative_knowledge.js' },
    { category: 'unit', file: 'test_perspectives_selection_and_screen.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_protagonist_control.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_protagonist_identity.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_narrative_rewind_and_privacy.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_codex_app_server_protocol.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_codex_gm_client.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_codex_gm_login_host.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_claude_gm_client.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_antigravity_gm_client.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_grok_gm_client.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_grok_gm_login_host.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_deepseek_gm_client.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_deepseek_gm_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_deepseek_api_transport.js' },
    { category: 'unit', file: 'test_grok_gm_protocol.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_antigravity_gm_protocol.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_ai_client_integration.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_ai_connection_status.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_ai_client_bundle.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_mcp_public_events.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_public_game_graphic.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_player_lab.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_player_lab_runner.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_player_lab_support.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_remote_ai_gateway.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_remote_tunnel_witness.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_chat_native_card.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_voice_companion.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_voice_client.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_live_extension_qa.js', consumesCompiledOutput: true },
    { category: 'validate', file: 'validate_utf8_docs.js' },
    { category: 'validate', file: 'check_version_consistency.js' },
    { category: 'validate', file: 'check_i18n_keys.js' },
    { category: 'validate', file: 'validate_webview_html_structure.js' },
    { category: 'validate', file: 'validate.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_combat_manifest_coverage.js', description: 'guards the combat gate: every combat suite registered exactly once', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_state_manager.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_media_paths.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_image_gen_circuit_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_media_profile_compatibility.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_comfyui_workflow_catalog.js' },
    { category: 'unit', file: 'test_image_gen_settings_resolve.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_image_gen_runner_context.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_image_gen_model_suggest.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_comfyui_media_contract.py', runner: 'python' },
    { category: 'unit', file: 'test_comfyui_job_lifecycle.py', runner: 'python' },
    { category: 'unit', file: 'test_portrait_artifact_adoption.py', runner: 'python' },
    { category: 'unit', file: 'test_portrait_artifact_sync.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_lorebook_save.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_lorebook_redos.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_scenario_director.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_party_director.js', consumesCompiledOutput: true },
    { category: 'smoke', file: 'test_sample_scenarios.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_sample_world_map.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_world_map_home_view.js' },
    { category: 'smoke', file: 'test_ui_showcase_scenarios.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_scenario_pack_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_memory_bank.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_migrate_game_state.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_remote_media_signature_core.js', consumesCompiledOutput: true },
    { category: 'smoke', file: 'test_remote_play_server.js', timeoutMs: 90000, consumesCompiledOutput: true },
    { category: 'smoke', file: 'test_ws_functionality.js', timeoutMs: 90000, consumesCompiledOutput: true },
    { category: 'unit', file: 'test_validate_game_state.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_game_state_sanitize.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_dice_roller.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_gameplay_spine_check_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_waterway_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_water_navigation_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_water_navigation_store.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_water_navigation_host.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_gm_prompt_builder_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_campaign_kit_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_mod_system_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_mod_substrate_v1.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_mod_activation_gate_boundaries.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_mod_content_adapters.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_mod_presentation_adapters.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_mod_install_lifecycle.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_mod_manager.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_campaign_resources_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_settlement_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_settlement_prompt_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_settlement_prompt_host.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_settlement_location_path_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_settlement_location_resolve_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_settlement_location_resolve_host.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_worldview_location_scoped_settlement.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_worldview_settlement_focus.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_webview_settlement_focus.js' },
    { category: 'unit', file: 'test_webview_settlement_render_source.js' },
    { category: 'unit', file: 'test_webview_settlement_2d_framing.js' },
    { category: 'unit', file: 'test_webview_world_mode_persistence.js' },
    { category: 'unit', file: 'test_webview_world_location_nav_stability.js' },
    { category: 'unit', file: 'test_webview_responsive_narrow.js' },
    { category: 'unit', file: 'test_ui_presentation.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_logistics_layout.js' },
    { category: 'unit', file: 'test_logistics_route_geometry.js' },
    { category: 'unit', file: 'test_logistics_visual_encoding.js' },
    { category: 'unit', file: 'test_logistics_navigation.js' },
    { category: 'unit', file: 'test_webview_logistics_interactions.js' },
    { category: 'unit', file: 'test_webview_logistics_persistence.js' },
    { category: 'unit', file: 'test_worldview_logistics_scopekey.js' },
    { category: 'unit', file: 'test_living_trade_settlement_showcase.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_settlement_state_entity_dedupe.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_settlement_layout_layer_normalization.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_settlement_stock_zero_semantics.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_map_overlay_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_map_overlay_replay_remote.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_settlement_event_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_settlement_view_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_settlement_m4_cross_ledger_atomicity.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_settlement_prompt_bloat_long_session.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_settlement_webview_sanitization.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_settlement_diorama_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_settlement_diorama_bridge.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_settlement_diorama_revision_z.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_settlement_town_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_derived_town.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_derived_town_host.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_settlement_land_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_webview_town_view.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_world_terrain_view.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_map_overlay_context_coherence.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_spawn_with_timeout.js', timeoutMs: 15000, consumesCompiledOutput: true },
    { category: 'unit', file: 'test_vehicle_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_vehicle_state.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_vehicle_ops.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_world_intent_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_world_intent_wi2.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_gameplay_spine_vehicle_shadow.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_gameplay_spine_vehicle_repair_plan.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_gameplay_spine_vehicle_repair_commit.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_gameplay_spine_vehicle_repair_ingress.js' },
    { category: 'unit', file: 'test_combat_encounter_turn_ops.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_command_palette_gating.js' },
    { category: 'unit', file: 'test_vehicle_state_document_v2_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_vehicle_state_document_owner.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_vehicle_state_document_owner_durability.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_vehicle_state_writer_coordination.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_world_intent_wi3b.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_world_intent_wi4_effect_accounting.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_world_intent_wi5_sanity_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_world_intent_wi5b_sanity_host.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_ledger_migration_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_ledger_migration_host_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_ledger_migration_writeback_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_ledger_migration_restore_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_state_orchestrator_descriptor_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_state_orchestrator_plan_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_state_orchestrator_plan_host_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_vehicle_view_core.js', consumesCompiledOutput: true },
    { category: 'smoke', file: 'test_webview_vehicle_garage.js' },
    { category: 'unit', file: 'test_region_hazard_prompt_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_vehicle_integration_core.js', consumesCompiledOutput: true },
    { category: 'smoke', file: 'test_webview_vehicle_integration.js' },
    { category: 'unit', file: 'test_mobile_base_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_mobile_base_bridge.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_mobile_base_ops.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_mobile_base_move_vehicle_only.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_mobile_base_interior_disclosure.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_mobile_base_view_core.js', consumesCompiledOutput: true },
    { category: 'smoke', file: 'test_webview_mobile_base_panel.js' },
    { category: 'unit', file: 'test_mobile_base_interior_core.js', consumesCompiledOutput: true },
    { category: 'smoke', file: 'test_webview_mobile_base_interior.js' },
    { category: 'unit', file: 'test_webview_mobile_base_footprint.js' },
    { category: 'unit', file: 'test_webview_mobile_base_marker_association.js' },
    { category: 'unit', file: 'test_settlement_marker_layer_semantics.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_settlement_layer_expansion_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_settlement_expansion_retry_determinism.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_settlement_layout_turn_ops_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_settlement_layout_turn_ops.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_sell_discovery_trade_ops.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_turn_artifact_commit_atomicity.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_cross_ledger_partial_failure.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_runtime_turn_result_acceptance.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_accepted_turn_side_effect_deferral.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_checkpoint_complete_state_snapshot.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_runtime_accepted_replay_guard.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_turn_ledger_valid_noop.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_ledger_sanitization.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_campaign_job_board_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_campaign_job_quest_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_discovery_appraisal_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_discovery_ledger_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_scrapbound_sample_integrity.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_playtest_unblock_001.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_latest_main_play_fixes.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_discovery_turn_ops_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_agentic_discovery_ops.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_prompt_context_budget.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_prompt_budget_eviction.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_context_budgeter.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_game_rules_load.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_context_inspector_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_context_inspector_integration.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_prompt_candidate_purity.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_prompt_budget_shadow_integration.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_prompt_receipt_accepted_consumption.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_combat_consequence_prompt_v1c.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_combat_consequence_budget_atomic.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_prompt_inspector_readonly.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_prompt_chunk_activation.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_webview_handlers_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_model_scanner.js', consumesCompiledOutput: true },
    { category: 'smoke', file: 'test_webview_bundle.js' },
    { category: 'smoke', file: 'test_webview_world_modules.js' },
    { category: 'smoke', file: 'test_webview_genre_chrome.js' },
    { category: 'unit', file: 'test_world_forge.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_game_rules_core.js' },
    { category: 'unit', file: 'test_rules_profile_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_rules_profile_apply_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_game_qa_runner_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_determinism_spine_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_noai_soak_runner_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_campaign_combat_soak_core.js', consumesCompiledOutput: true, timeoutMs: 90000 },
    { category: 'unit', file: 'test_shopkeeper_direct_trade_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_player_agent_mcp.js', consumesCompiledOutput: true, timeoutMs: 60000 },
    { category: 'unit', file: 'test_action_recorder.js', consumesCompiledOutput: true, timeoutMs: 60000 },
    { category: 'unit', file: 'test_game_action_commerce.js', consumesCompiledOutput: true, timeoutMs: 60000 },
    { category: 'unit', file: 'test_shopkeeper_repair.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_end_day_world_progression.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_market_travel_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_gameplay_spine_market_travel_preview.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_gameplay_spine_market_travel_effect_plan.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_noai_travel_plan_core.js', consumesCompiledOutput: true },
    { category: 'smoke', file: 'test_playable_v0_player_action_hub.js' },
    { category: 'unit', file: 'test_noai_trading_sample.js' },
    { category: 'smoke', file: 'test_noai_trading_start_hub_webview.js' },
    { category: 'smoke', file: 'test_noai_trading_action_hub_webview.js' },
    { category: 'smoke', file: 'test_relay_viewport_theme_layout.js' },
    { category: 'unit', file: 'test_deterministic_workspace_mutation_gate.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_gameplay_input_fastpath.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_entity_identity_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_entity_reference_inventory_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_world_state.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_world_pacing_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_world_state_warning_buffer.js', consumesCompiledOutput: true },

    { category: 'unit', file: 'test_debug_trace_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_debug_trace_host.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_debug_trace_emit_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_debug_trace_emit_host.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_debug_trace_emit_p2.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_debug_trace_cross_run_identity.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_debug_trace_large_npc_budget.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_debug_trace_ring_eviction.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_debug_trace_coalesce.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_debug_trace_live_run.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_narrative_time_passage_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_chronicle_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_pacing_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_faction_reputation_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_travel_encounter_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_replay_export_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_replay_export_gm_timeline.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_replay_export_concurrent_mutation.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_replay_export_sanitize_core.js', consumesCompiledOutput: true },

    { category: 'unit', file: 'test_living_world_turn_ops.js', consumesCompiledOutput: true },

    { category: 'unit', file: 'test_market_price_multiplier.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_faction_market_demand.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_economy_shock_commodity_role.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_economy_profile.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_economy_flow_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_economy_flow_integration.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_economy_processing_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_economy_operational_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_economy_logistics_view_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_economy_logistics_preview.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_economy_logistics_webview.js' },
    { category: 'unit', file: 'test_webview_logistics_camera.js' },
    { category: 'unit', file: 'test_living_world_market_debug_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_living_world_commerce_ui_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_webview_trade_projection.js' },
    { category: 'unit', file: 'test_noai_phase0.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_npc_whereabouts_trust_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_npc_agency_webview_sanitize.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_webview_payload_whitelist.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_sync_file_queue_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_independent_ledger_write_queue.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_workspace_state_queue_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_state_orchestrator_executor_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_state_orchestrator_executor_host.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_state_orchestrator_rollback.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_split_brain_queue_edge_cases.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_workspace_write_circuit_breaker.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_world_state_quest_accept_observer_race.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_commerce_persist_debounce.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_state_merge_commerce_race.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_state_merge_inventory_race.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_commerce_turn_interleave.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_commerce_flush_gm_timing.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_replay_export_parlor_fields.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_world_view_simulation_payload.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_living_world_player_role_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_since_last_visit_host.js', consumesCompiledOutput: true },

    { category: 'unit', file: 'test_npc_relationship_host.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_npc_bond_effects_core.js' },
    { category: 'unit', file: 'test_npc_life_events_core.js' },
    { category: 'unit', file: 'test_player_bond_core.js' },
    { category: 'unit', file: 'test_event_exclusion_list.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_parlor_session_core.js' },
    { category: 'unit', file: 'test_parlor_session_isolation.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_parlor_first_use_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_parlor_character_switch_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_parlor_character_switch_webview.js' },
    { category: 'unit', file: 'test_parlor_prompt_builder_core.js' },
    { category: 'unit', file: 'test_in_world_prompt_builder_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_domain_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_domain_prompt_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_domain_turn_ops.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_domain_ledger_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_domain_balance_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_domain_since_last_visit.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_domain_officer_bond_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_domain_council_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_domain_audience_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_rival_lord_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_domain_mission_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_mass_battle_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_domain_turn_merge_conflict.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_guild_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_guild_request_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_guild_quest_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_guild_drift_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_connection_profile_core.js' },
    { category: 'unit', file: 'test_persona_core.js' },
    { category: 'unit', file: 'test_persona_preset_core.js' },
    { category: 'unit', file: 'test_persona_preset_host.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_persona_preset_webview.js' },
    { category: 'unit', file: 'test_parlor_background_core.js' },
    { category: 'unit', file: 'test_parlor_promote_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_parlor_promote_save.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_scenario_load_save.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_parlor_campaign_transition_core.js' },
    { category: 'unit', file: 'test_parlor_campaign_transition_host.js' },
    { category: 'unit', file: 'test_parlor_campaign_transition_webview.js' },
    { category: 'unit', file: 'test_parlor_archive_core.js' },
    { category: 'unit', file: 'test_parlor_demote_core.js' },
    { category: 'unit', file: 'test_npc_registry.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_npc_voice_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_tts_provider_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_tts_bridge_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_world_map_generator.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_fog_of_war_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_cartography_reveal_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_map_feedback_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_auto_location_image_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_cartography_layout_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_cartography_assets.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_structure_art.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_world_map_models.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_cartography_path_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_cartography_path_utils.js' },
    { category: 'smoke', file: 'test_cartography_layout_smoke.js' },
    { category: 'unit', file: 'test_tile_overmap_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_comfyui_cartography_lora.py', runner: 'python' },
    { category: 'unit', file: 'test_cartography_theme_styles_sync.py', runner: 'python' },
    { category: 'unit', file: 'test_cartography_empty_regions.py', runner: 'python' },
    { category: 'validate', file: 'validate_cartography_workflow.js' },
    { category: 'validate', file: 'validate_cartography_workflow_direct.js' },
    { category: 'unit', file: 'test_world_forge_generator.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_world_genesis_setup.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_world_genesis_experience.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_location_image_builder.js', consumesCompiledOutput: true },

    { category: 'unit', file: 'test_npc_bridge.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_quest_generator.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_agentic_gm_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_visual_memory.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_visual_composer.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_visual_composer_drop.js' },
    { category: 'unit', file: 'test_vlm_queue_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_tavern_card_importer.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_character_cards.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_vsix_files.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_field_battle_page.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_protagonist_bootstrap_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_vscode_lm_turn_result_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_world_observatory_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_observer_tick_side_effect_contract.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_event_classification.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_symbol_registry.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_knowledge_lookup.js' },
    { category: 'unit', file: 'test_antigravity_file_bridge.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_antigravity_relay_webview.js' },
    { category: 'unit', file: 'test_relay_banner_recovery.js' },
    { category: 'unit', file: 'test_antigravity_installer.js' },
    { category: 'unit', file: 'test_install_common_sha256.js' },
    { category: 'unit', file: 'test_antigravity_installer_bootstrap.js' },
    { category: 'unit', file: 'test_antigravity_skill_installer.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_absent_whisper_secrets.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_recent_talk_in_prompt.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_narrative_initiative.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_narrative_world.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_narrative_keepsakes.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_narrative_ties.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_own_techniques.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_quick_fights.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_play_style.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_hero_stats.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_fight_helpers_and_history.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_reply_wait.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_gm_settings_while_waiting.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_split_role_reports.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_saga_privacy.py', runner: 'python' },
    { category: 'unit', file: 'test_git_timeline.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_world_lines_store.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_world_lines_host.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_world_lines_map.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_lorebook.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_state_patch.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_turn_result_pipeline.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_webview_diorama_product_path.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_webview_logistics_navigation.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_antigravity_relay_core.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_gameplay_slice1_decision_surface.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_genre_world_reproduction_availability.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_genre_world_preset_slice1_baseline.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_parlor_settings_webview.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_parlor_right_pane_webview.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_webview_vehicle_intent_preview.js', consumesCompiledOutput: true },
    { category: 'unit', file: 'test_antigravity_install_chain.js', timeoutMs: 240000, consumesCompiledOutput: true },
    { category: 'unit', file: 'test_relay_banner_resizer.js' },
    { category: 'unit', file: 'test_test_console.js', timeoutMs: 120000, consumesCompiledOutput: true },
    {
        category: 'simulation',
        file: 'run_simulation_tests.js',
        consumesCompiledOutput: true,
        timeoutMs: 180000,
        description: 'deterministic world-engine regression batch (simulation_test_manifest.js)',
    },
    ...COMBAT_MANIFEST_ENTRIES,
];

for (const entry of MANIFEST) {
    if (entry.category === 'unit' && SIMULATION_BATCH_FILES.has(entry.file)) {
        throw new Error(`unit manifest must not list simulation-batch script: ${entry.file}`);
    }
}

function parseMode(argv) {
    if (argv.includes('--list')) { return 'list'; }
    if (argv.includes('--validate')) { return 'validate'; }
    if (argv.includes('--unit')) { return 'unit'; }
    if (argv.includes('--smoke')) { return 'smoke'; }
    if (argv.includes('--simulation')) { return 'simulation'; }
    return 'all';
}

function resolvePythonCommand() {
    for (const cmd of ['python', 'python3']) {
        const probe = spawnSync(cmd, ['--version'], { encoding: 'utf-8' });
        if (probe.status === 0) { return cmd; }
    }
    return 'python';
}

const PYTHON_CMD = resolvePythonCommand();

function resolveRunner(entry) {
    if (entry.runner === 'python') {
        return PYTHON_CMD;
    }
    return process.execPath;
}

/**
 * Totals reported by the compiled `node:test` combat suites, so CI states plainly
 * how many combat assertions actually ran instead of only whether the step passed.
 */
const combatTotals = { groups: 0, tests: 0, pass: 0, fail: 0 };

/**
 * Reads `tests`/`pass`/`fail` from a `node:test` run summary.
 *
 * Both reporters must be handled: local TTY runs use `spec` (`ℹ tests 8`) while
 * CI is non-TTY, where Node 20 defaults to `tap` (`# tests 8`). Getting this
 * wrong silently reports zero executed combat tests, which is exactly the blind
 * spot this gate exists to remove — `test_combat_manifest_coverage.js` pins it.
 */
function parseNodeTestTotals(output) {
    const read = (key) => {
        const match = String(output).match(new RegExp(`^[#ℹ]\\s*${key}\\s+(\\d+)\\s*$`, 'm'));
        return match ? Number(match[1]) : 0;
    };
    return { tests: read('tests'), pass: read('pass'), fail: read('fail') };
}

function accumulateNodeTestTotals(output) {
    const totals = parseNodeTestTotals(output);
    combatTotals.tests += totals.tests;
    combatTotals.pass += totals.pass;
    combatTotals.fail += totals.fail;
    return totals.tests;
}

/**
 * Runs one group of compiled `node:test` suites in a single child process.
 * Output is streamed through so CI keeps the per-suite detail, and captured so
 * the run can report combat totals.
 */
function runNodeTestGroup(entry) {
    const files = (entry.files || []).map((file) => path.join('out', file));
    const missing = files.filter((file) => !fs.existsSync(path.join(ROOT, file)));
    if (missing.length) {
        return { ok: false, ms: 0, error: `missing compiled suites (run npm run compile): ${missing.join(', ')}` };
    }

    const timeoutMs = Number.isFinite(entry.timeoutMs)
        ? Math.max(1000, Math.floor(entry.timeoutMs))
        : DEFAULT_TIMEOUT_MS;
    const started = Date.now();
    const result = spawnSync(process.execPath, ['--test', ...files], {
        cwd: ROOT,
        encoding: 'utf-8',
        env: process.env,
        timeout: timeoutMs,
        maxBuffer: 32 * 1024 * 1024,
    });
    const ms = Date.now() - started;
    const output = `${result.stdout || ''}${result.stderr || ''}`;
    if (output) { process.stdout.write(output); }

    if (result.error) {
        if (result.error.code === 'ETIMEDOUT') {
            return { ok: false, ms, error: `timeout after ${timeoutMs}ms` };
        }
        return { ok: false, ms, error: result.error.message };
    }

    combatTotals.groups++;
    const tests = accumulateNodeTestTotals(output);
    console.log(`   ${entry.file}: ${files.length} suite file(s), ${tests} test(s)`);

    const code = result.status ?? 1;
    return code === 0 ? { ok: true, ms } : { ok: false, ms, error: `exit ${code}` };
}

function runEntry(entry) {
    if (entry.runner === 'node-test') {
        return runNodeTestGroup(entry);
    }
    const scriptPath = path.join(SCRIPTS, entry.file);
    if (!fs.existsSync(scriptPath)) {
        return { ok: false, ms: 0, error: `missing: ${entry.file}` };
    }

    const runner = resolveRunner(entry);
    const args = entry.runner === 'python' ? [scriptPath] : [scriptPath];
    const timeoutMs = Number.isFinite(entry.timeoutMs)
        ? Math.max(1000, Math.floor(entry.timeoutMs))
        : DEFAULT_TIMEOUT_MS;
    const started = Date.now();
    const result = spawnSync(runner, args, {
        cwd: ROOT,
        stdio: 'inherit',
        env: process.env,
        timeout: timeoutMs,
    });
    const ms = Date.now() - started;
    if (result.error) {
        if (result.error.code === 'ETIMEDOUT') {
            return { ok: false, ms, error: `timeout after ${timeoutMs}ms` };
        }
        return { ok: false, ms, error: result.error.message };
    }
    const code = result.status ?? 1;
    if (code !== 0) {
        return { ok: false, ms, error: `exit ${code}` };
    }
    return { ok: true, ms };
}

function filterManifest(mode) {
    if (mode === 'all') { return MANIFEST; }
    return MANIFEST.filter((e) => e.category === mode);
}

function printList() {
    const counts = { validate: 0, unit: 0, smoke: 0, simulation: 0 };
    for (const e of MANIFEST) { counts[e.category]++; }
    console.log('LoreRelay test manifest\n');
    for (const cat of ['validate', 'unit', 'smoke', 'simulation']) {
        console.log(`## ${cat} (${counts[cat]})`);
        for (const e of MANIFEST.filter((x) => x.category === cat)) {
            const runner = e.runner === 'python' ? 'python' : e.runner === 'node-test' ? 'node --test' : 'node';
            const timeout = e.timeoutMs ? ` timeout=${e.timeoutMs}ms` : '';
            const note = e.description ? `  E${e.description}` : '';
            const suites = e.files ? ` (${e.files.length} suite file(s): ${e.files.join(', ')})` : '';
            console.log(`  - [${runner}] ${e.file}${timeout}${note}${suites}`);
        }
        console.log('');
    }
    const combatFiles = MANIFEST.filter((e) => e.runner === 'node-test').reduce((sum, e) => sum + e.files.length, 0);
    console.log(`Total entries: ${MANIFEST.length} (+ nested tests inside validate.js)`);
    console.log(`Combat node:test groups: ${COMBAT_TEST_GROUPS.length} covering ${combatFiles} compiled suite files`);
}

function main() {
    const mode = parseMode(process.argv.slice(2));
    if (mode === 'list') {
        printList();
        return;
    }

    const suite = filterManifest(mode);
    const label = mode === 'all'
        ? 'all (validate + unit + smoke + simulation)'
        : mode;

    console.log('=== LoreRelay Test Runner ===');
    console.log(`Mode: ${label}`);
    console.log(`Scripts: ${suite.length}`);
    console.log('');

    const results = [];
    for (const entry of suite) {
        const tag = `[${entry.category}]`;
        console.log(`\n--- ${tag} ${entry.file} ---`);
        const outcome = runEntry(entry);
        if (outcome.ok) {
            console.log(`=> PASS (${outcome.ms}ms)`);
            results.push({ entry, ok: true, ms: outcome.ms });
        } else {
            console.log(`=> FAIL (${outcome.ms}ms)  E${outcome.error}`);
            results.push({ entry, ok: false, ms: outcome.ms, error: outcome.error });
        }
    }

    const passed = results.filter((r) => r.ok).length;
    const failed = results.length - passed;
    const totalMs = results.reduce((s, r) => s + r.ms, 0);

    console.log('');
    console.log('=== Summary ===');
    console.log(`Passed: ${passed}/${results.length}`);
    if (failed > 0) {
        console.log('Failed:');
        for (const r of results.filter((x) => !x.ok)) {
            console.log(`  - [${r.entry.category}] ${r.entry.file}: ${r.error}`);
        }
    }
    if (combatTotals.groups > 0) {
        console.log(`Combat suites: ${combatTotals.groups} group(s), ${combatTotals.tests} tests, ${combatTotals.pass} passed, ${combatTotals.fail} failed`);
    }
    console.log(`Duration: ${(totalMs / 1000).toFixed(1)}s`);

    if (failed > 0) {
        process.exit(1);
    }
}

if (require.main === module) {
    main();
}

module.exports = {
    DEFAULT_TIMEOUT_MS,
    MANIFEST,
    filterManifest,
    parseMode,
    parseNodeTestTotals,
    printList,
    resolveRunner,
    runEntry,
};

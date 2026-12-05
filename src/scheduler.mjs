// Alias entry point for the shared-dock scheduler (the clerk's scheduling API).
// The implementation and all tests live in ./dock.mjs.
export * from './dock.mjs';
export {solve as schedule, arrange as scheduleControls} from './dock.mjs';

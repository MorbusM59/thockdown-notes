/// <reference types="vite/client" />

interface Window {
	thockdownNotes?: import('@thockdown/notes/store/noteLifecycle').NoteLifecycleApi;
	thockdownState?: import('./shared/appState').AppStateApi;
	thockdownExternalFiles?: import('./shared/externalFiles').ExternalFilesApi;
	thockdownTextures?: import('./shared/textures').TextureCacheApi;
	thockdownSpellCheck?: import('./shared/spellCheck').SpellCheckApi;
	thockdownLoadouts?: import('@thockdown/look/loadouts').UiLoadoutApi;
	thockdownFileSync?: import('./shared/fileSync').FileSyncApi;
	thockdownSections?: import('./shared/sections').EditorSectionsApi;
	thockdownExport?: import('./shared/exportApi').ExportApi;
	windowControls?: import('./shared/windowControls').WindowControlsApi;
}

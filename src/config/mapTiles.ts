// Shared map tile configuration for FarmVeda.
// No API key is required for these providers.
//
// Street tiles come from OpenStreetMap (https://tile.openstreetmap.org).
// This service is intended for light use. For production or heavy traffic,
// switch to a keyed provider (e.g. MapTiler) by replacing `streetUrl`/`satelliteUrl`
// and wiring VITE_MAPTILER_KEY back in.
//
// Satellite tiles come from Esri World Imagery (https://server.arcgisonline.com).
export const MAP_TILES = {
  street: {
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap contributors</a>',
  },
  satellite: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    maxZoom: 18,
    attribution: 'Tiles &copy; Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community',
  },
} as const;

export type MapTileStyle = keyof typeof MAP_TILES;

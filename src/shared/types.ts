export interface GlobeMarker {
  /** [latitude, longitude] */
  location: [number, number];
  /** Marker size, 0..1 scale used by cobe */
  size: number;
  /** ISO 3166-1 alpha-2 country code */
  country: string;
  /** Unique visitors from this country */
  visitors: number;
}

export interface GlobeData {
  markers: GlobeMarker[];
  totalVisitors: number;
  totalCountries: number;
}

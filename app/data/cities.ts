// Where a review's location sits on the world map: [latitude, longitude]. A review whose location matches none of
// these simply gets no pin. Country names fall back to a point in that country.
export const cities: Record<string, [number, number]> = {
  // Nigeria
  lagos: [6.52, 3.38], ikeja: [6.6, 3.35], lekki: [6.45, 3.6], abuja: [9.06, 7.49], jos: [9.9, 8.86], kano: [12, 8.52], kaduna: [10.52, 7.44],
  ibadan: [7.38, 3.94], 'port harcourt': [4.82, 7.03], enugu: [6.46, 7.55], benin: [6.34, 5.63], warri: [5.52, 5.75], owerri: [5.48, 7.03],
  onitsha: [6.15, 6.79], aba: [5.12, 7.37], uyo: [5.04, 7.91], calabar: [4.95, 8.32], abeokuta: [7.16, 3.35], ilorin: [8.5, 4.55],
  akure: [7.25, 5.2], osogbo: [7.77, 4.56], 'ile-ife': [7.48, 4.56], makurdi: [7.73, 8.52], minna: [9.61, 6.56], lokoja: [7.8, 6.74],
  sokoto: [13.06, 5.24], maiduguri: [11.85, 13.16], bauchi: [10.31, 9.84], yola: [9.2, 12.48], gombe: [10.29, 11.17], zaria: [11.07, 7.7],
  asaba: [6.2, 6.73], awka: [6.21, 7.07], abakaliki: [6.32, 8.11], umuahia: [5.53, 7.49], lafia: [8.49, 8.52], katsina: [12.99, 7.6],
  // Africa
  accra: [5.6, -0.19], kumasi: [6.69, -1.62], nairobi: [-1.29, 36.82], johannesburg: [-26.2, 28.05], 'cape town': [-33.92, 18.42],
  cairo: [30.04, 31.24], kigali: [-1.95, 30.06], kampala: [0.35, 32.58], 'dar es salaam': [-6.79, 39.21], dakar: [14.72, -17.47],
  abidjan: [5.36, -4.01], lome: [6.13, 1.22], cotonou: [6.37, 2.39], douala: [4.05, 9.7], yaounde: [3.87, 11.52], lusaka: [-15.39, 28.32], harare: [-17.83, 31.05],
  // Europe and the Middle East
  london: [51.51, -0.13], manchester: [53.48, -2.24], birmingham: [52.49, -1.89], leeds: [53.8, -1.55], glasgow: [55.86, -4.25], dublin: [53.35, -6.26],
  paris: [48.86, 2.35], berlin: [52.52, 13.4], amsterdam: [52.37, 4.9], madrid: [40.42, -3.7], rome: [41.9, 12.5], lisbon: [38.72, -9.14],
  dubai: [25.2, 55.27], 'abu dhabi': [24.45, 54.38], doha: [25.29, 51.53], riyadh: [24.71, 46.68], istanbul: [41.01, 28.98],
  // The Americas and Asia
  'new york': [40.71, -74.01], houston: [29.76, -95.37], atlanta: [33.75, -84.39], dallas: [32.78, -96.8], chicago: [41.88, -87.63],
  'los angeles': [34.05, -118.24], washington: [38.9, -77.04], maryland: [39.05, -76.64], toronto: [43.65, -79.38], calgary: [51.05, -114.07],
  vancouver: [49.28, -123.12], montreal: [45.5, -73.57], 'sao paulo': [-23.55, -46.63], mumbai: [19.08, 72.88], delhi: [28.61, 77.21],
  singapore: [1.35, 103.82], 'kuala lumpur': [3.14, 101.69], guangzhou: [23.13, 113.26], shenzhen: [22.54, 114.06], yiwu: [29.31, 120.08],
  beijing: [39.9, 116.4], shanghai: [31.23, 121.47], 'hong kong': [22.32, 114.17], sydney: [-33.87, 151.21], melbourne: [-37.81, 144.96],
  // Countries, when no city is given
  nigeria: [9.08, 8.68], ghana: [7.95, -1.02], kenya: [0.02, 37.91], 'south africa': [-30.56, 22.94], uk: [52.36, -1.17], 'united kingdom': [52.36, -1.17],
  england: [52.36, -1.17], ireland: [53.41, -8.24], usa: [39.8, -98.6], 'united states': [39.8, -98.6], america: [39.8, -98.6], canada: [56.13, -106.35],
  germany: [51.17, 10.45], france: [46.23, 2.21], italy: [41.87, 12.57], spain: [40.46, -3.75], netherlands: [52.13, 5.29], uae: [23.42, 53.85],
  qatar: [25.35, 51.18], 'saudi arabia': [23.89, 45.08], china: [35.86, 104.2], india: [20.59, 78.96], malaysia: [4.21, 101.98], australia: [-25.27, 133.78],
}

/** The map point for a free-text location such as "Ikeja, Lagos" or "London, UK". Cities are listed before
 *  countries, so "Lagos, Nigeria" lands on Lagos. */
export function placeOf(location: string | null | undefined): { name: string; at: [number, number] } | null {
  const text = ` ${String(location ?? '').toLowerCase().replace(/[^a-z\s-]/g, ' ').replace(/\s+/g, ' ')} `
  const pick = Object.keys(cities).find((name) => text.includes(` ${name} `))
  return pick ? { name: pick.replace(/\b\w/g, (c) => c.toUpperCase()), at: cities[pick]! } : null
}

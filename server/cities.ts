import { AppError } from './errors.ts';

type Area = { name: string; lat: number; lng: number };
/** Neighbourhoods a user can pick as their address. The first one is the city's default. */
export const CITIES: Record<string, Area[]> = {
  Bengaluru: [
    { name: 'MG Road', lat: 12.9716, lng: 77.5946 }, { name: 'Indiranagar', lat: 12.9784, lng: 77.6408 },
    { name: 'Koramangala', lat: 12.9352, lng: 77.6245 }, { name: 'Jayanagar', lat: 12.925, lng: 77.5938 },
    { name: 'Malleshwaram', lat: 13.0031, lng: 77.5643 },
  ],
  Mumbai: [
    { name: 'Kurla', lat: 19.076, lng: 72.8777 }, { name: 'Bandra West', lat: 19.0596, lng: 72.8295 },
    { name: 'Dadar', lat: 19.0178, lng: 72.8478 }, { name: 'Andheri East', lat: 19.1136, lng: 72.8697 },
    { name: 'Powai', lat: 19.1176, lng: 72.906 },
  ],
  Delhi: [
    { name: 'Connaught Place', lat: 28.6139, lng: 77.209 }, { name: 'Karol Bagh', lat: 28.6519, lng: 77.1909 },
    { name: 'Lajpat Nagar', lat: 28.5677, lng: 77.2433 }, { name: 'Hauz Khas', lat: 28.5494, lng: 77.2001 },
  ],
  Hyderabad: [
    { name: 'Charminar Road', lat: 17.385, lng: 78.4867 }, { name: 'Banjara Hills', lat: 17.4126, lng: 78.4482 },
    { name: 'Begumpet', lat: 17.4447, lng: 78.4664 }, { name: 'Secunderabad', lat: 17.4399, lng: 78.4983 },
  ],
  Chennai: [
    { name: 'Park Town', lat: 13.0827, lng: 80.2707 }, { name: 'T. Nagar', lat: 13.0418, lng: 80.2341 },
    { name: 'Mylapore', lat: 13.0368, lng: 80.2676 }, { name: 'Anna Nagar', lat: 13.085, lng: 80.2101 },
  ],
  Pune: [
    { name: 'Shivajinagar', lat: 18.5204, lng: 73.8567 }, { name: 'Koregaon Park', lat: 18.5362, lng: 73.8939 },
    { name: 'Kothrud', lat: 18.5074, lng: 73.8077 }, { name: 'Viman Nagar', lat: 18.5679, lng: 73.9143 },
  ],
};

const ALIASES: Record<string, string> = {
  bangalore: 'Bengaluru', bengaluru: 'Bengaluru', bombay: 'Mumbai', mumbai: 'Mumbai', delhi: 'Delhi', 'new delhi': 'Delhi',
  hyderabad: 'Hyderabad', madras: 'Chennai', chennai: 'Chennai', pune: 'Pune', poona: 'Pune',
};

export function resolveCity(input: string): string {
  const city = ALIASES[input.trim().toLowerCase()];
  if (!city) throw new AppError('UNKNOWN_CITY', `Twiggy delivers in ${Object.keys(CITIES).join(', ')}.`);
  return city;
}

export function resolveArea(city: string, area?: string): Area {
  const areas = CITIES[city]!;
  if (!area) return areas[0]!;
  const found = areas.find((a) => a.name.toLowerCase() === area.trim().toLowerCase());
  if (!found) throw new AppError('UNKNOWN_AREA', `Pick one of these areas in ${city}: ${areas.map((a) => a.name).join(', ')}.`);
  return found;
}

import { loadTrafficInputs } from "./trafficQuery";
import {
	buildTrafficSnapshot,
	type TrafficSnapshot
} from "./trafficSnapshot";

export type { TrafficSnapshot };

export async function loadTraffic(): Promise<TrafficSnapshot> {
	const inputs = await loadTrafficInputs();
	return buildTrafficSnapshot(inputs);
}

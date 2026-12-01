"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { normalizeVisitPath } from "@/lib/visits";

export default function VisitBeacon() {
	const pathname = usePathname();

	useEffect(() => {
		const path = normalizeVisitPath(pathname);
		if (!path) return;
		const body = JSON.stringify({ path });

		if (typeof navigator.sendBeacon === "function") {
			const sent = navigator.sendBeacon(
				"/api/visits",
				new Blob([body], { type: "application/json" })
			);
			if (sent) return;
		}

		void fetch("/api/visits", {
			method: "POST",
			body,
			headers: { "content-type": "application/json" },
			keepalive: true
		}).catch(() => {});
	}, [pathname]);

	return null;
}

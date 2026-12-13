"use client";

import dynamic from "next/dynamic";

const MakerTour = dynamic(() => import("./MakerTour"), { ssr: false });

export default MakerTour;

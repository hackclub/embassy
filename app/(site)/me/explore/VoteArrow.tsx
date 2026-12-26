import { ArrowBigUpIcon } from "lucide-react";

export default function VoteArrow({ voted = false }: { voted?: boolean }) {
  return <ArrowBigUpIcon aria-hidden="true" size={18} fill={voted ? "currentColor" : "none"} />;
}

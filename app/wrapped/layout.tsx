import { Anton } from "next/font/google";
import "./wrapped.css";

const wrappedDisplay = Anton({
  weight: "400",
  subsets: ["latin"],
  variable: "--font-wrappedDisplay",
  display: "swap"
});

export default function WrappedLayout({ children }: { children: React.ReactNode }) {
  return <div className={wrappedDisplay.variable}>{children}</div>;
}

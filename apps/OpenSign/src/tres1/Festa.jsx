import { useEffect, useState } from "react";
import Confetti from "react-confetti";

const CORES = ["#f56806", "#ff9a52", "#14346b", "#2f66b5", "#2b2726"];

// Confete nas cores da marca, uma vez só. Quem pediu menos movimento no aparelho não vê.
export default function Festa() {
  const [tela, setTela] = useState({ width: window.innerWidth, height: window.innerHeight });
  useEffect(() => {
    const medir = () => setTela({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener("resize", medir);
    return () => window.removeEventListener("resize", medir);
  }, []);
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return null;
  return (
    <Confetti
      {...tela}
      style={{ position: "fixed", zIndex: 1000, pointerEvents: "none" }}
      colors={CORES}
      recycle={false}
      numberOfPieces={220}
      gravity={0.22}
    />
  );
}

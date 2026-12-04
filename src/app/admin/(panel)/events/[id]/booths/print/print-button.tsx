"use client";

export default function PrintButton() {
  return (
    <button type="button" className="btn bg-pink text-white" onClick={() => window.print()}>
      🖨️ 列印
    </button>
  );
}

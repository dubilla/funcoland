"use client";

export default function TypeFilter({ types = [], value = "", onChange }) {
  return (
    <label className="mb-6 flex min-w-0 flex-col gap-2 text-sm text-gray-300 sm:flex-row sm:items-center">
      Type
      <select
        value={value}
        onChange={event => onChange(event.target.value)}
        className="min-w-0 max-w-full cursor-pointer rounded-lg border border-gray-700 bg-[#0f172a] px-3 py-2 text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-400"
      >
        <option value="">All types</option>
        {value && !types.includes(value) && (
          <option value={value}>{value} (unavailable)</option>
        )}
        {types.map(type => (
          <option key={type} value={type}>
            {type}
          </option>
        ))}
      </select>
    </label>
  );
}

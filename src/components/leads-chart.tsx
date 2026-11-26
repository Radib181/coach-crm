"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const fmtDay = (d: string) =>
  new Date(`${d}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });

/** New contacts per day, last 30 days. Single series: the title names it, so no legend. */
export function LeadsChart({ data }: { data: { day: string; leads: number }[] }) {
  return (
    <div className="h-56 w-full" role="img" aria-label={`New leads per day, last 30 days. Total ${data.reduce((a, d) => a + d.leads, 0)}.`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: -20 }} barCategoryGap={2}>
          <CartesianGrid vertical={false} stroke="#e4e2dc" />
          <XAxis
            dataKey="day"
            tickFormatter={fmtDay}
            interval={6}
            tick={{ fontSize: 11, fill: "#6b6962" }}
            tickLine={false}
            axisLine={{ stroke: "#d6d3cc" }}
          />
          <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#6b6962" }} tickLine={false} axisLine={false} />
          <Tooltip
            cursor={{ fill: "#2a78d6", fillOpacity: 0.08 }}
            labelFormatter={(d) => fmtDay(String(d))}
            formatter={(v) => [v, "New leads"]}
            contentStyle={{ borderRadius: 8, border: "1px solid #e4e2dc", fontSize: 12 }}
          />
          <Bar dataKey="leads" fill="#2a78d6" radius={[4, 4, 0, 0]} maxBarSize={18} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

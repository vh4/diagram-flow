"use client";

import { AntdRegistry } from "@ant-design/nextjs-registry";
import { ConfigProvider } from "antd";
import type { ReactNode } from "react";

export function AntdProvider({ children }: { children: ReactNode }) {
  return (
    <AntdRegistry>
      <ConfigProvider
        theme={{
          token: {
            colorPrimary: "#3B6FF5",
            colorInfo: "#3B6FF5",
            colorSuccess: "#16A36A",
            colorWarning: "#D97706",
            colorError: "#D93D42",
            colorText: "#101828",
            colorTextSecondary: "#667085",
            colorTextPlaceholder: "#98A2B3",
            colorBorder: "#CBD2DF",
            colorBorderSecondary: "#E4E8F0",
            colorBgContainer: "#FFFFFF",
            borderRadius: 8,
            controlHeight: 36,
            fontSize: 13,
            fontFamily: "var(--font-jakarta), ui-sans-serif, system-ui, sans-serif",
          },
          components: {
            Input: { activeShadow: "0 0 0 2px rgba(59,111,245,.16)" },
            InputNumber: { activeShadow: "0 0 0 2px rgba(59,111,245,.16)" },
            Select: { optionSelectedBg: "#EAF0FF" },
          },
        }}
      >
        <div className="wb-antd h-full">{children}</div>
      </ConfigProvider>
    </AntdRegistry>
  );
}

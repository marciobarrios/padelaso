"use client";

import { useState, type ReactNode } from "react";
import { useGroup } from "@/components/group/group-provider";

/**
 * Home's place for the banners the server picks for `groupId`, mounted when Home's
 * content shows. After a switch to another group the server sends that group's
 * banners; if they come after the content, they wait for the next visit instead of
 * pushing Home down (MAR-813).
 */
export function HomeBannerSlot({ groupId, children }: { groupId: string; children: ReactNode }) {
  const { activeGroup } = useGroup();
  const otherGroup = !!activeGroup && activeGroup.id !== groupId;
  const [late] = useState(otherGroup);
  return late || otherGroup ? null : children;
}

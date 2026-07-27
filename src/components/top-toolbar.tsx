"use client";

import type { ReactNode } from "react";
import {
  Check,
  ImageDown,
  ImagePlus,
  Layers,
  MapPinPlus,
  MapPinned,
  Pentagon,
  PencilRuler,
  Route,
  SlidersHorizontal,
  Spline,
  Type,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { ThemeToggle } from "@/components/theme-toggle";
import { BackupMenu } from "@/components/backup-menu";
import { BASEMAPS } from "@/lib/basemaps";
import { useAppStore, type DrawTool } from "@/store/app-store";

function ToolButton({
  label,
  active,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant={active ? "secondary" : "ghost"}
            size="icon-sm"
            aria-label={label}
            onClick={onClick}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** 下拉菜单的图标按钮：Tooltip.Trigger 嵌套 render 组合 DropdownMenuTrigger（Base UI 官方组合方式） */
function MenuToolButton({
  label,
  active,
  children,
}: {
  label: string;
  active?: boolean;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <DropdownMenuTrigger
            render={
              <Button
                variant={active ? "secondary" : "ghost"}
                size="icon-sm"
                aria-label={label}
              />
            }
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** 顶部工具栏：纯图标 + Tooltip，按「照片 / 地图标注 / 系统」分组 */
export function TopToolbar({ onUpload }: { onUpload: () => void }) {
  const addingPin = useAppStore((s) => s.addingPin);
  const setAddingPin = useAppStore((s) => s.setAddingPin);
  const activeTool = useAppStore((s) => s.activeTool);
  const setActiveTool = useAppStore((s) => s.setActiveTool);
  const basemap = useAppStore((s) => s.basemap);
  const setBasemap = useAppStore((s) => s.setBasemap);
  const setExportDialogOpen = useAppStore((s) => s.setExportDialogOpen);
  const showRouteOrder = useAppStore((s) => s.showRouteOrder);
  const showRouteLength = useAppStore((s) => s.showRouteLength);
  const showPolygonArea = useAppStore((s) => s.showPolygonArea);
  const setShowRouteOrder = useAppStore((s) => s.setShowRouteOrder);
  const setShowRouteLength = useAppStore((s) => s.setShowRouteLength);
  const setShowPolygonArea = useAppStore((s) => s.setShowPolygonArea);

  const toggleTool = (tool: DrawTool) =>
    setActiveTool(activeTool === tool ? null : tool);

  return (
    <div className="absolute bottom-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-0.5 rounded-lg border bg-background/90 p-1 shadow-sm backdrop-blur">
      <span className="px-2 text-sm font-semibold">Pinpic</span>
      <Separator orientation="vertical" className="mx-0.5 h-5" />

      {/* 照片 */}
      <ToolButton label="上传照片" onClick={onUpload}>
        <ImagePlus />
      </ToolButton>

      <Separator orientation="vertical" className="mx-0.5 h-5" />

      {/* 地图标注 */}
      <ToolButton
        label="添加图钉"
        active={addingPin}
        onClick={() => setAddingPin(!addingPin)}
      >
        <MapPinPlus />
      </ToolButton>
      <ToolButton
        label="添加标记"
        active={activeTool === "note"}
        onClick={() => toggleTool("note")}
      >
        <MapPinned />
      </ToolButton>
      <ToolButton
        label="添加文字"
        active={activeTool === "text"}
        onClick={() => toggleTool("text")}
      >
        <Type />
      </ToolButton>
      <ToolButton
        label="画路线"
        active={activeTool === "route"}
        onClick={() => toggleTool("route")}
      >
        <Route />
      </ToolButton>
      <DropdownMenu>
        <MenuToolButton
          label="绘制工具"
          active={activeTool === "drawLine" || activeTool === "drawPolygon"}
        >
          <PencilRuler />
        </MenuToolButton>
        <DropdownMenuContent>
          <DropdownMenuItem onClick={() => toggleTool("drawLine")}>
            <Spline /> 画线
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => toggleTool("drawPolygon")}>
            <Pentagon /> 画区域
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {/* 底图切换：默认 Carto 跟随主题，OSM / 卫星为栅格 */}
      <DropdownMenu>
        <MenuToolButton label="切换底图">
          <Layers />
        </MenuToolButton>
        {/* 菜单默认锁定为 trigger 宽度（图标按钮很窄），w-auto 放开让文字一行显示 */}
        <DropdownMenuContent className="w-auto whitespace-nowrap">
          {BASEMAPS.map((b) => (
            <DropdownMenuItem key={b.id} onClick={() => setBasemap(b.id)}>
              <Check
                className={basemap === b.id ? "opacity-100" : "opacity-0"}
              />
              {b.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {/* 标注显示开关：序号/长度/面积，屏幕与导出图保持一致 */}
      <DropdownMenu>
        <MenuToolButton label="标注显示选项">
          <SlidersHorizontal />
        </MenuToolButton>
        <DropdownMenuContent className="w-auto whitespace-nowrap">
          <DropdownMenuItem onClick={() => setShowRouteOrder(!showRouteOrder)}>
            <Check className={showRouteOrder ? "opacity-100" : "opacity-0"} />
            路线编号
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => setShowRouteLength(!showRouteLength)}
          >
            <Check className={showRouteLength ? "opacity-100" : "opacity-0"} />
            路线长度
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => setShowPolygonArea(!showPolygonArea)}
          >
            <Check className={showPolygonArea ? "opacity-100" : "opacity-0"} />
            区域面积
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Separator orientation="vertical" className="mx-0.5 h-5" />

      {/* 系统 */}
      <ToolButton label="导出截图" onClick={() => setExportDialogOpen(true)}>
        <ImageDown />
      </ToolButton>
      <BackupMenu />
      <ThemeToggle />
      <Tooltip>
        <TooltipTrigger render={<SidebarTrigger aria-label="切换侧栏" />} />
        <TooltipContent>切换侧栏</TooltipContent>
      </Tooltip>
    </div>
  );
}

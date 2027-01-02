import React from "react"
import { useTranslation } from "react-i18next"

import {
  Sidebar,
  SidebarContent,
  SidebarRail,
} from "@renderer/components/ui/sidebar"
import { AccountChip } from "@renderer/components/layout/account-chip"
import { useAccountStore } from "@renderer/store/account"
import { NavComputer } from "./nav-computer"
import { SidebarBrand } from "./sidebar-brand"
import { SidebarStatus } from "./sidebar-status"

/**
 * This Computer's navigation: the switch to the Workspace and the app and this
 * computer at the top (SidebarBrand), This Computer's menu, and this
 * computer's status at the bottom. The Workspace side has no
 * sidebar — the web app brings its own — and switches with the tab bar across
 * its top instead (WorkspaceBar).
 *
 * At the bottom, this computer's state, and — when an account is signed in —
 * the account row with its sign-out button. This Computer works without an
 * account, so the row only appears when there is one to sign out of.
 *
 * Collapsible to an icon rail; only the user collapses or widens it (see
 * store/sidebar.ts).
 */
export function AppSidebar(): React.JSX.Element {
  const { t } = useTranslation()
  const account = useAccountStore((s) => s.account)
  const toggle = t("nav.toggleSidebar")
  return (
    // No rule down its edge: the page beside it is an inset card that carries
    // its own outline.
    <Sidebar collapsible="icon" className="group-data-[side=left]:border-r-0">
      <SidebarBrand />
      <SidebarContent>
        <NavComputer />
      </SidebarContent>
      {account && (
        <div
          className="group-data-[collapsible=icon]:hidden border-t border-sidebar-border px-3 py-2"
          data-testid="sidebar-account"
        >
          <AccountChip showLabel />
        </div>
      )}
      <SidebarStatus />
      <SidebarRail aria-label={toggle} title={toggle} />
    </Sidebar>
  )
}

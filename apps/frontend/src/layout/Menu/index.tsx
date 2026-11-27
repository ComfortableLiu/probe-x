import React, { memo, useEffect, useMemo, useRef, useState } from "react"
import { Menu, MenuProps } from "antd"
import * as styles from "./styles.module.scss"
import { classnames } from "@utils/classnames"
import { allRouteDetailsWithAliasMap, allRoutes, allRoutesWithAliasMap, joinRoutePath } from "@/router"
import { Help, Logout, Me, MenuUnfoldOne, User } from "@icon-park/react"
import { Link } from "react-router"
import { useLocation } from "react-router-dom"
import ssoAuth from "@/lib/request/sso/ssoAuth"
import { useModel } from "@/hooks"
import { IUserModel } from "@/store/models/user/type"
import type { IRouteItem } from "@/router/type"

const MenuView = () => {

  const [collapsed, setCollapsed] = useState(false)
  const [openKeys, setOpenKeys] = useState<string[]>([])
  // 标记是否已经初始化过 openKeys（只在首次加载时自动展开）
  const isInitializedRef = useRef(false)

  type MenuItem = Required<MenuProps>['items'][number];

  const location = useLocation()

  const { userInfo } = useModel<IUserModel>('userModel')

  // 假设登录页路径为 /login，根据实际情况调整
  const isLoginPage = location.pathname === '/login'

  // 当前选择的选项，根据路由展示的
  const selectedKeys = useMemo(() => allRoutesWithAliasMap.get(location.pathname)?.key, [location.pathname])

  // 只在首次加载时根据当前路由展开全部祖先目录
  useEffect(() => {
    if (isLoginPage || isInitializedRef.current) return
    const currentRoute = allRouteDetailsWithAliasMap.get(location.pathname)
    if (currentRoute) setOpenKeys(currentRoute.ancestorKeys)
    isInitializedRef.current = true
  }, [location.pathname, isLoginPage])

  const buildMenuItems = (routeItems: IRouteItem[], parentPath = ''): MenuItem[] => {
    return routeItems
      .filter(route => !route.meta?.isHidden)
      .map(route => {
        const fullPath = joinRoutePath(parentPath, route.path)
        return {
          key: route.key,
          icon: route.meta?.icon,
          label: route.component && fullPath ? <Link to={fullPath}>{route.name}</Link> : route.name,
          children: route.children ? buildMenuItems(route.children, fullPath || '') : undefined,
        }
      })
  }

  const items: MenuItem[] = buildMenuItems(allRoutes)

  const switchCollapsed = () => {
    setCollapsed(!collapsed)
  }

  if (isLoginPage) {
    return null
  }

  return (
    <div
      className={classnames(styles.sider, {
        [styles.collapsed]: collapsed,
      })}
    >
      <Menu
        className={styles.menu}
        inlineCollapsed={collapsed}
        mode="inline"
        selectedKeys={selectedKeys ? [selectedKeys] : []}
        openKeys={openKeys}
        onOpenChange={setOpenKeys}
        items={items}
      />
      <div>
        <Menu
          className={styles.menu}
          inlineCollapsed={collapsed}
          mode="vertical"
          items={[{
            key: 'account',
            icon: <Me theme="outline" size="16" fill="currentColor" />,
            label: <span className={classnames({ collapsed })}>{userInfo?.nickname || userInfo?.username || '未知'}</span>,
            children: [{
              key: 'account-center',
              icon: <User theme="outline" size="16" fill="currentColor" />,
              label: (
                <Link to="/account">
                  <span className={classnames({ collapsed })}>个人中心</span>
                </Link>
              ),
            }, {
              key: 'guide',
              icon: <Help theme="outline" size="16" fill="currentColor" />,
              label: (
                <Link to="/guide">
                  <span className={classnames({ collapsed })}>系统说明</span>
                </Link>
              ),
            }, {
              key: 'logout',
              icon: <Logout theme="outline" size="16" fill="currentColor" />,
              label: <span className={classnames({ collapsed })}>退出登录</span>,
              onClick: () => ssoAuth.gotoLoginPage(),
            }],
          }, {
            key: 'collapse',
            icon: <MenuUnfoldOne theme="outline" size="16" fill="currentColor" />,
            label: <span className={classnames({ collapsed })}>收起</span>,
            onClick: () => switchCollapsed(),
          }]}
        />
      </div>
    </div>
  )
}

export default memo(MenuView)

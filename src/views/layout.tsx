export function SiteHeader({ showLogout = false }: { showLogout?: boolean }) {
  return (
    <header class="container">
      <nav>
        <ul>
          <li>
            <a href="/">
              <strong>Todo</strong>
            </a>
          </li>
        </ul>
        {showLogout ? (
          <ul>
            <li>
              <a href="/plan">予定を組む</a>
            </li>
            <li>
              <button type="button" class="secondary outline" data-sign-out>
                ログアウト
              </button>
            </li>
          </ul>
        ) : null}
      </nav>
    </header>
  );
}

export function TodoNotFoundPage() {
  return (
    <>
      <SiteHeader showLogout />
      <main class="container">
        <p>Todoが見つかりません</p>
        <p>
          <a href="/">戻る</a>
        </p>
      </main>
    </>
  );
}

export function ErrorPage() {
  return (
    <>
      <SiteHeader />
      <main class="container">
        <p>問題が発生しました。時間をおいて再度お試しください。</p>
      </main>
    </>
  );
}

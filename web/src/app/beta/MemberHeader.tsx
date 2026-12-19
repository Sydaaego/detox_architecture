export default function MemberHeader({route='today',showProfile=true}:{route?:'today'|'week'|'assistant'|'profile';showProfile?:boolean}){
  return <header className="top">
    <a className="brand member-brand" href={'/member/first-day/index.html#'+route}>
      <img src="/member/logo-mark.webp" alt="" width="40" height="19"/>Хилинг
    </a>
    {showProfile?<a className="profile-link" href="/member/first-day/index.html#profile">Профиль</a>:<span className="demo-mode">Закрытая бета</span>}
  </header>;
}

import type {Metadata} from 'next';
import './style.css';
export const metadata:Metadata={
  title:'Хилинг · Подключение',
  robots:{index:false,follow:false},
  manifest:'/manifest.webmanifest',
  icons:{apple:'/icon-192.png',icon:'/icon-192.png'}
};
export default function Layout({children}:{children:React.ReactNode}){
  return <html lang="ru"><body>{children}</body></html>;
}

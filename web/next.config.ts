import type {NextConfig} from 'next';
const config:NextConfig={
  output:'standalone',
  poweredByHeader:false,
  serverExternalPackages:['pg','@prisma/adapter-pg'],
  async headers(){
    return [
      {source:'/:path*',headers:[
        {key:'X-Content-Type-Options',value:'nosniff'},
        {key:'X-Frame-Options',value:'DENY'},
        {key:'Referrer-Policy',value:'no-referrer'},
        {key:'X-Robots-Tag',value:'noindex, nofollow'}
      ]},
      {source:'/sw.js',headers:[{key:'Cache-Control',value:'no-cache'}]}
    ];
  }
};
export default config;

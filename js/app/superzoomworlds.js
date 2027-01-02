// Super zoom worlds (v42): what a leaf, petal, fruit, bark, cut wood or mushroom is made of, from its skin to its atoms.
// Nothing here is a picture. Every level is worked out per pixel when it comes into view, on a lattice whose cell the
// processor finds in 64-bit numbers; the graphics chip only adds small offsets, so it stays sharp at a billion times zoom.
// The lattice, noise, atom and light code and the leaf's cells come from the Infinite Zoom System (same team, v. d0a8250).
const COMMON = `#version 300 es
precision highp float;precision highp int;precision highp sampler2D;
//DEF
out vec4 O;
uniform vec2 R,J,C,Li,OFF;uniform float H,RY;
uniform vec2 F[8];uniform ivec2 B[8];uniform mat2 M[8];uniform float Z[8];
uniform vec2 NF[7];uniform ivec2 NB[7];uniform vec2 NZ[7];
uniform int NA;uniform vec4 AT[32];uniform vec2 AC;uniform vec2 NU;uniform float HA;
uniform sampler2D PH;uniform float H0,ASP;uniform vec3 TINT,TL;
struct Mt{vec3 c;float sp;float gl;float ir;float ao;float a;vec3 e;};
bool FULL;
uvec2 pcg(uvec2 v){v=v*1664525u+1013904223u;v.x+=v.y*1664525u;v.y+=v.x*1664525u;v^=v>>16u;v.x+=v.y*1664525u;v.y+=v.x*1664525u;v^=v>>16u;return v;}
vec2 h2(ivec2 i,int s){return vec2(pcg(uvec2(i)+uvec2(uint(s)*7919u,uint(s)*104729u)))*2.3283064e-10;}
float h1(ivec2 i,int s){return h2(i,s).x;}
float vn(vec2 f,ivec2 b,int s){vec2 i=floor(f),u=f-i;ivec2 c=b+ivec2(i);u=u*u*(3.-2.*u);
 return mix(mix(h1(c,s),h1(c+ivec2(1,0),s),u.x),mix(h1(c+ivec2(0,1),s),h1(c+ivec2(1,1),s),u.x),u.y);}
float wn(vec2 p,int s){return vn(p,ivec2(0),s);}
/* noise that wraps in x, for angles */
float vnp(vec2 f,int per,int s){vec2 i=floor(f),u=f-i;int x=int(i.x),y=int(i.y);int a=((x%per)+per)%per,b=(a+1)%per;u=u*u*(3.-2.*u);
 return mix(mix(h1(ivec2(a,y),s),h1(ivec2(b,y),s),u.x),mix(h1(ivec2(a,y+1),s),h1(ivec2(b,y+1),s),u.x),u.y);}
/* endless surface grain: seven octaves that slide with the zoom */
float grain(vec2 uv){float h=0.;for(int i=0;i<7;i++){h+=(vn(NF[i]+uv*NZ[i].x,NB[i],40)-.5)/NZ[i].x*NZ[i].y;}return h;}
/* low-frequency noise and phase over 2^n cells, seamless as the camera changes cell */
float ln(vec2 f,ivec2 b,int n,int s){return vn((vec2(b&((1<<n)-1))+f)/float(1<<n),b>>n,s);}
float ph(float f,int b,int n){return (float(b&((1<<n)-1))+f)/float(1<<n)*6.2832;}
vec2 lat(int k,vec2 uv){return F[k]+M[k]*uv;}
float vis(int k,float a,float b){return smoothstep(a,b,RY*.5/Z[k]);}
float deep(int k){return smoothstep(.004,.04,Z[k]);}
/* RY is the full screen height even while a frame is drawn smaller, so levels never change when motion stops */
/* cells: x nearest, y second minus nearest, zw offset from cell centre */
vec4 vor(vec2 f,ivec2 b,int s,float j,out ivec2 id){vec2 i=floor(f),u=f-i;float a=9.,c=9.;vec2 o=vec2(0);ivec2 bi=b+ivec2(i);id=bi;
 for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ivec2 g=ivec2(x,y);vec2 d=u-vec2(g)-.5-(h2(bi+g,s)-.5)*j;float q=dot(d,d);if(q<a){c=a;a=q;o=d;id=bi+g;}else if(q<c)c=q;}
 a=sqrt(a);c=sqrt(c);return vec4(a,c-a,o);}
float hexd(vec2 p){p=abs(p);return max(p.x*.866+p.y*.5,p.y);}
vec3 elc(int e){return e==0?vec3(.86,.88,.9):e==1?vec3(.09,.1,.12):e==2?vec3(.05,.2,.85):e==3?vec3(.85,.05,.04):e==4?vec3(.1,.75,.15):e==5?vec3(.33,.4,.52):vec3(.46,.27,.16);}
float elr(int e){return e==0?.62:e==1?.95:e==2?.9:e==3?.88:e==4?1.15:e==5?1.2:1.28;}
/* molecule layer: atoms repeat in a cell, sizes in angstrom */
void mol(int k,vec2 uv,inout float h,inout Mt m){float v=vis(k,5.,34.);if(v<=0.||HA<.012)return;
 vec2 f=lat(k,uv);float z=-5.,rm=0.;int el=1;
 for(int i=0;i<NA;i++){vec4 a=AT[i];float r=elr(int(a.w));
  vec2 d=f-a.xy;d-=round(d);d*=AC;float q=r*r-dot(d,d);if(q>0.){float t=a.z+sqrt(q);if(t>z){z=t;el=int(a.w);rm=sqrt(q)/r;}}
  d=f-a.xy-LAY2;d-=round(d);d*=AC;q=r*r-dot(d,d);if(q>0.){float t=a.z-2.6+sqrt(q);if(t>z){z=t;el=int(a.w);rm=sqrt(q)/r;}}}
 h=mix(h,z/HA*smoothstep(.02,.2,HA),v);
 if(FULL){vec3 c=elc(el);if(z<-4.5)c=vec3(.012,.016,.03);m.c=mix(m.c,c,v);m.sp=mix(m.sp,.55,v);m.gl=mix(m.gl,.62,v);m.ir*=1.-v;m.ao=mix(m.ao,(smoothstep(-4.0,.9,z)*.94+.06)*(.38+.62*rm)*1.15,v);m.e*=1.-v;}}
/* the photo of the real surface, smoothed between its pixels (B-spline, four reads); fourth channel: 1 = the tapped surface, 0 = something behind it */
vec4 photo4(vec2 uv){vec2 w=(C+uv*H)/H0,z=vec2(textureSize(PH,0)),p=(vec2(w.x/ASP,w.y)*.5+.5)*z-.5,i=floor(p),f=p-i;
 vec2 a=(1.-f)*(1.-f)*(1.-f)/6.,b=(4.-6.*f*f+3.*f*f*f)/6.,d=f*f*f/6.,c=1.-a-b-d,g=a+b,k=c+d;vec4 s=vec4(i-.5+b/g,i+1.5+d/k);s/=z.xyxy;
 return g.y*(g.x*textureLod(PH,s.xy,0.)+k.x*textureLod(PH,s.zy,0.))+k.y*(g.x*textureLod(PH,s.xw,0.)+k.x*textureLod(PH,s.zw,0.));}
vec3 photo(vec2 uv){return photo4(uv).rgb;}
vec4 photo1(vec2 uv){vec2 w=(C+uv*H)/H0;return textureLod(PH,vec2(w.x/ASP,w.y)*.5+.5,0.);} /* as taken, so the hand-over itself changes nothing */
/* the surface's own colour: from the photo near the top, settling to its middle further down */
vec3 own(vec2 uv){float w=smoothstep(.02,.5,H/H0);return w<=0.?TINT:mix(TINT,TINT*clamp(pow(photo(uv),vec3(2.2))/TL,.25,3.),w);}
float rows(vec2 f,ivec2 b,int s,float gap,float wob,out float on,out float id){f.y+=wob*sin(ph(f.x,b.x,3))+wob*.6*(ln(f,b,2,s+1)-.5)*4.;float r=floor(f.y);int y=b.y+int(r);id=h1(ivec2(y,7),s);on=step(gap,h1(ivec2(y,b.x>>5),s+2));float v=(f.y-r-.5)*2.;return sqrt(max(0.,1.-v*v));}
/* bundles of fibres, two sheets crossing: the walls of every plant and fungus cell */
void fibres(int k,int j,vec2 uv,vec3 ca,vec3 cb,float a,float b,inout float h,inout Mt m){float v=vis(k,a,b);if(v<=0.)return;float o1,i1,o2,i2;
 vec2 f=lat(k,uv),g=lat(j,uv);float t=rows(f,B[k],61,.24,.16,o1,i1),u=rows(g,B[j],65,.1,.16,o2,i2);float tw=.10*sin(6.2832*(f.x*.9+i1*7.)+f.y*6.),tv=.10*sin(6.2832*(g.x*.9+i2*7.)+g.y*6.);
 float top=o1*step(.12,t),z=mix(u*(.34+tv*.3)-.45,t*(.42+tw*.3),top);h=mix(h,h*.15,v)+z/Z[k]*v*deep(k);
 if(FULL){vec3 c=mix(mix(ca,cb,i2)*.62,mix(ca,cb,i1),top)*(.9+1.2*(top>.5?tw:tv));m.c=mix(m.c,c,v*.96);m.ao=mix(m.ao,mix(.30+.35*u,.55+.45*t,top),v);m.sp=mix(m.sp,.28,v);m.gl=mix(m.gl,.4,v);m.e*=1.-v;}}
/* thin layers laid over each other, seen as steps */
void sheets_(int k,vec2 uv,vec3 ca,vec3 cb,float a,float b,inout float h,inout Mt m){float v=vis(k,a,b);if(v<=0.)return;vec2 f=lat(k,uv);float w=ln(f,B[k],2,71)*3.2+ln(f,B[k],0,72)*.5;float y=(float(B[k].y&1)+f.y)*.5+w,r=floor(y),q=y-r;
 float e=fwidth(y)*1.2;float z=smoothstep(1.,1.-max(e,.10),q);h+=(z*.20+q*.10)/Z[k]*v*deep(k);
 if(FULL){float i=h1(ivec2(int(r)+(B[k].y>>1),3),73);m.c=mix(m.c,mix(ca,cb,i)*(.72+.34*q),v*.9);m.ao*=mix(1.,.62+.38*smoothstep(0.,.16,q),v);m.sp=mix(m.sp,.34,v);m.gl=mix(m.gl,.5,v);}}
`;
const TAIL = `
const vec3 VOID=vec3(.004,.006,.013);
vec3 cloud(vec2 uv){vec2 f=lat(MK,uv);float s=0.;vec3 c=vec3(0);
 for(int i=0;i<NA;i++){vec4 a=AT[i];vec2 d=f-a.xy;d-=round(d);float r=length(d*AC),w=exp(-r*3.1/elr(int(a.w)));s+=w;c+=w*(elc(int(a.w))*.8+vec3(.06,.1,.16));}
 vec3 o=VOID+c*.24;
 for(int i=1;i<7;i++){float z=NZ[i].x;float w=smoothstep(5.,9.,z)*(1.-smoothstep(26.,48.,z));if(w<=0.)continue;
  vec2 g=NF[i]+uv*z,b=floor(g);ivec2 id=NB[i]+ivec2(b);vec2 q=h2(id,51);float on=step(h1(id,52),s*.42);
  float d=length(g-b-.14-.72*q);o+=(c/(s+.01)*1.3+.22)*on*w*smoothstep(.14,.02,d)*(.35+q.x*q.x*1.1);}
 return o;}
vec3 lit(Mt m,vec3 n,vec2 uv){vec3 L=normalize(vec3(Li,1.05)),V=normalize(vec3(-uv*.2,1.)),Q=normalize(L+V);
 float d=max(dot(n,L),0.),nh=max(dot(n,Q),0.),s=pow(nh,mix(8.,260.,m.gl*m.gl)),fr=pow(1.-max(dot(n,V),0.),4.);
 vec3 r=reflect(-V,n);float sky=smoothstep(-.3,1.1,r.y*.7-r.x*.35+.25);
 vec3 c=m.c*(.26*(.55+.45*n.y+.4)+1.15*d)*m.ao;
 c+=m.sp*(s*(.35+1.4*m.gl)+(.06+fr*.5)*sky*.6)*m.ao*vec3(1.,.98,.94);
 if(m.ir>0.)c+=m.ir*IRID(n,nh,uv,V)*m.ao;
 return c+m.e;}
void main(){vec2 uv=(2.*(gl_FragCoord.xy+J)-R)/R.y-OFF;float e=2./RY;
 Mt m=Mt(vec3(.5),.2,.3,0.,1.,1.,vec3(0));FULL=true;float h=map(uv,m);Mt q=m;FULL=false;
 vec2 g=vec2(map(uv+vec2(e,0),q)-h,map(uv+vec2(0,e),q)-h)/e;g*=min(1.,3./(length(g)+1e-4));
 vec3 c=lit(m,normalize(vec3(-g,1.)),uv);
 if(HA<2.6){float w=smoothstep(2.4,.55,HA);c=mix(c,mix(VOID,cloud(uv),smoothstep(.004,.09,HA)),w);}
 vec2 gp=HA<9.?uv-NU:uv+C/H;float gs=HA<9.?smoothstep(1.4,.12,HA):smoothstep(5.,34.,H);
 c=mix(c,VOID,smoothstep(5.,30.,H));
 if(gs>0.){float d=dot(gp,gp);c+=gs*(vec3(1.,.93,.8)*.0011/(d+.00035)+vec3(.25,.45,.9)*.006/(d+.03));}
 c*=EXPO;c=c*(1.+c*.12)/(1.+c*.55);c=pow(max(c,0.),vec3(1./2.2));
 float w0=smoothstep(.35,1.,H/H0),w1=smoothstep(.006,.03,H/H0);if(w1>0.){vec4 f=photo4(uv),f1=photo1(uv);f=mix(f,f1,smoothstep(.45,.85,H/H0));c=mix(c,f.rgb,max(w0,w1*smoothstep(.75,.35,f.a)));}O=vec4(c,1.);}
`;
const LEAF = `
#ifdef NOVEIN
#define WOB .03
#else
#define WOB .12
#endif
#define EXPO 1.55
vec3 IRID(vec3 n,float nh,vec2 uv,vec3 V){return vec3(1.)*pow(nh,30.);}
uniform vec3 PIG;
float map(vec2 uv,inout Mt m){float g=grain(uv),h=g*.16,veg=0.,rel=smoothstep(.002,.03,H)*(1.-smoothstep(.15,.5,H));
#ifdef NOVEIN
 float n0=0.,n1=0.;ivec2 id;
#elif defined(ROW)
 float v0=0.,v1=0.,n0=0.,n1=0.;ivec2 id;{float vr=vis(0,2.,10.);if(vr>0.){vec2 f=lat(0,uv);float y=abs(fract(f.x+.06*sin(f.y*.7))-.5);n0=smoothstep(.12,.02,y)*vr*.8;}}
#else
 ivec2 id;float v0=vis(0,3.,14.),v1=vis(1,3.,16.);float n0=0.,n1=0.;
 if(v0>0.){vec4 c=vor(lat(0,uv),B[0],3,.8,id);n0=smoothstep(.085,.03,c.y)*v0;}
 if(v1>0.){vec4 c=vor(lat(1,uv),B[1],4,.85,id);n1=smoothstep(.11,.04,c.y)*v1;}
#endif
 float net=max(n0*.8,n1*.5);
 h-=net*.0016/H*rel;
 float cellFade=vis(2,2.5,10.);
 if(FULL){vec3 bl=own(uv);m.c=mix(bl,bl*1.5+vec3(.05,.07,.01),net*.42*(1.-smoothstep(.3,.8,H/H0)));m.e=bl*.12;m.a=1.;m.sp=.2;m.gl=.42;m.ir=0.;m.ao=1.;}
 /* jigsaw skin cells and breathing pores */
 float v2=cellFade;
 if(v2>0.){vec2 f=lat(2,uv);float nz=ln(f,B[2],1,19)*7.;vec2 w=f+WOB*vec2(sin(12.566*f.y+nz),sin(12.566*f.x-nz));ivec2 b;vec4 c=vor(w,B[2],8,.75,b);vec2 z=h2(b,9);
  
#ifdef ROW
  bool pore=z.x>.45&&(b.x&3)==0;
#elif defined(NOVEIN)
  bool pore=false;
#else
  bool pore=z.x>.70;
#endif
 float wall=smoothstep(.10,.03,c.y);float dome=smoothstep(0.,.5,c.y);
  float hh=dome*.20-wall*.02;vec3 cc=TINT*(.78+.5*z.y);cc=mix(cc,TINT*1.7+vec3(.09,.10,.03),wall);float ao=1.;
  if(pore){float a=z.y*3.14;vec2 d=mat2(cos(a),-sin(a),sin(a),cos(a))*(f-w+c.zw);float el=length(d*vec2(1.,.72));float gu=smoothstep(.30,.27,el);float ph=.052*(1.-pow(min(abs(d.y)/.20,1.),2.));float sl=smoothstep(ph+.018,ph-.012,abs(d.x))*step(abs(d.y),.20);
   float ring=length(vec2((abs(d.x)-.125)/.125,d.y/.38));float bu=sqrt(max(0.,1.-ring*ring));
   hh=mix(hh,.06+bu*.20-sl*.35,gu);cc=mix(cc,TINT*1.25+vec3(.01,.04,.0),gu);cc=mix(cc,vec3(.004,.012,.004),sl*gu);ao=mix(1.,.55+.45*bu,gu)*(1.-.8*sl*gu);}
  h+=hh/Z[2]*v2*deep(2);if(FULL){m.c=mix(m.c,cc,v2*(1.-veg*.4));m.ao*=mix(1.,ao*(.72+.28*dome),v2);m.e*=1.-v2*.7;}}
 /* chloroplasts */
 float v3=vis(3,26.,75.);
 if(v3>0.){vec2 f=lat(3,uv);ivec2 b;vec4 c=vor(f,B[3],10,.30,b);vec2 z=h2(b,11);float a=z.x*6.28;vec2 d=mat2(cos(a),-sin(a),sin(a),cos(a))*c.zw;float l=length(d*vec2(1.,1.28))/.43;float in_=smoothstep(1.,.94,l);float hb=sqrt(max(0.,1.-l*l));
  h+=(hb*.42*in_+.05*vn(f*5.,B[3]*5,12))/Z[3]*v3*deep(3);
  if(FULL){float gr=vn(f*13.,B[3]*13,13);vec3 cc=mix(TINT*.55+vec3(.10,.13,.05),PIG*mix(.5,1.15,gr),in_);m.c=mix(m.c,cc,v3*.95);m.ao*=mix(1.,mix(.55+.4*smoothstep(1.,1.5,l),.6+.4*hb,in_),v3);m.sp=mix(m.sp,.3,v3);m.e*=1.-v3;}
  /* grana: stacks of thylakoid discs */
  float v4=vis(4,8.,26.)*in_;
  if(v4>0.){vec2 q=lat(4,uv);float rw=floor(q.y);int ry=B[4].y+int(rw);float ox=h1(ivec2(ry,3),14);float cx=floor(q.x+ox);ivec2 gd=ivec2(B[4].x+int(cx),ry);vec2 zz=h2(gd,15);float hw=.27+.13*zz.x,hh=.36+.09*zz.y;vec2 o=vec2(q.x+ox-cx-.5,q.y-rw-.5);
   float N=9.;float ly=fract((o.y+.5)*N);float wob=.02*sin(floor((o.y+.5)*N)*2.4+zz.x*9.);float pl_=sqrt(max(0.,1.-pow(abs(ly-.5)*2.15,2.)));float sg=step(abs(o.y),hh)*smoothstep(hw+.006,hw-.012,abs(o.x+wob)+.022*(1.-pl_));
   float pl=sqrt(max(0.,1.-pow(abs(ly-.5)*2.15,2.)));float ex=sqrt(max(0.,1.-pow(o.x/(hw+.02),2.)));
   float lm=smoothstep(.16,.06,abs(fract((o.y+.5)*3.+.05*sin(6.2832*q.x))-.5));
   float hz=sg*(.10+.26*ex)*(.55+.45*pl)+(1.-sg)*lm*.09;
   h+=hz/Z[4]*v4*deep(4)*(1.-.75*vis(5,3.,14.));
   if(FULL){float iv=v4;vec3 cc=mix(vec3(.30,.50,.12),vec3(.02,.22,.03),1.);cc=mix(PIG*.8+vec3(.07,.06,.03),PIG*.95,lm);cc=mix(cc,PIG*mix(.24,1.55,pl)*(.75+.5*zz.y),sg);m.c=mix(m.c,cc,iv*.95);m.ao*=mix(1.,mix(.6+.3*lm,.45+.55*pl,sg),iv);}}}
 /* protein complexes packed in the membrane */
 float v5=vis(5,2.5,11.);
 if(v5>0.){vec2 f=lat(5,uv);ivec2 b;vec4 c=vor(f,B[5],16,.35,b);vec2 z=h2(b,17);float a=atan(c.w,c.z)+z.x*6.;float l=c.x*(1.+.12*sin(a*3.)+.08*sin(a*7.+z.y*9.));float k=smoothstep(.44,.38,l);float bl=0.;for(int i=0;i<4;i++){float w=float(i)*1.5708+z.x*6.;vec2 d=c.zw-.19*vec2(cos(w),sin(w));bl=max(bl,sqrt(max(0.,.045-dot(d,d)))*3.4);}
  float bm=vn(f*9.,B[5]*9,18);h+=(k*(.12+bl*.42)+bm*.06)/Z[5]*v5*deep(5);
  if(FULL){vec3 cc=mix(vec3(.36,.38,.10)*.6,mix(vec3(.03,.36,.13),vec3(.12,.62,.16),z.y),k)*(.75+.5*bm);m.c=mix(m.c,cc,v5*.95);m.ao=mix(m.ao,mix(.5,.6+.45*bl,k),v5);}}
 mol(MK,uv,h,m);return h;}
`;

// ---- petals and fruit skins
const PETAL = `
#define EXPO 1.4
vec3 IRID(vec3 n,float nh,vec2 uv,vec3 V){return vec3(1.)*pow(nh,30.);}
float map(vec2 uv,inout Mt m){float h=grain(uv)*.16;if(FULL){m.c=own(uv);m.e=TINT*.10;m.sp=.22;m.gl=.45;m.ir=0.;m.ao=1.;m.a=1.;}
 float v=vis(0,2.5,10.);
 if(v>0.){vec2 f=lat(0,uv);ivec2 b;vec4 c=vor(f,B[0],21,.55,b);vec2 z=h2(b,22);float wall=smoothstep(.10,.02,c.y);
#ifdef FLAT
  float d=smoothstep(0.,.45,c.y);h+=(d*.13+.03*ln(f,B[0],1,23))/Z[0]*v*deep(0);float rr=0.;
#else
  float d=max(0.,1.-c.x*1.55);d=d*(1.5-.5*d);d=mix(d,sqrt(d),.45);float a=atan(c.w,c.z),vr=vis(0,70.,260.);float rr=(.5+.5*sin(a*30.+z.x*6.3+2.5*sin(c.x*9.+z.y*6.)))*smoothstep(.05,.2,c.x);h+=(d*.62+rr*.022*vr)/Z[0]*v*deep(0);rr*=vr;
#endif
  if(FULL){vec3 cc=TINT*(.72+.5*z.y);cc=mix(cc,TINT*.45,wall*.7);cc=mix(cc,cc*1.35+vec3(.03),d*.5+rr*.25);m.c=mix(m.c,cc,v*.95);m.ao*=mix(1.,.5+.5*d,v);m.e*=1.-v*.5;}}
 /* wax: small upright plates */
 v=vis(1,3.,13.);
 if(v>0.){vec2 f=lat(1,uv);ivec2 b;vec4 c=vor(f,B[1],25,.9,b);vec2 z=h2(b,26);float a=z.x*3.1416;vec2 d=vec2(c.z*cos(a)+c.w*sin(a),-c.z*sin(a)+c.w*cos(a));float p=smoothstep(.11,.07,abs(d.y+.05*sin(d.x*9.)))*smoothstep(.46,.38,abs(d.x))*step(.25,z.y);
  h+=(p*(.28+.14*z.y)+.05*ln(f,B[1],0,27))/Z[1]*v*deep(1);if(FULL){m.c=mix(m.c,mix(TINT*.75+vec3(.03),TINT*.5+vec3(.42,.42,.38),p),v*.92);m.ao*=mix(1.,.55+.45*p,v);m.sp=mix(m.sp,.4,v);m.gl=mix(m.gl,.6,v);}}
 sheets_(2,uv,TINT*.35+vec3(.30,.29,.24),TINT*.2+vec3(.52,.50,.42),4.,16.,h,m);
 mol(MK,uv,h,m);return h;}
`;
// ---- bark: cork crust, empty cork cells, their waxed walls, cellulose
const BARK = `
#define EXPO 1.5
vec3 IRID(vec3 n,float nh,vec2 uv,vec3 V){return vec3(1.)*pow(nh,30.);}
float map(vec2 uv,inout Mt m){float h=grain(uv)*.42;if(FULL){m.c=own(uv);m.e=vec3(0);m.sp=.10;m.gl=.2;m.ir=0.;m.ao=1.;m.a=1.;}
 /* flakes of crust, with breathing pores (lenticels) */
 float v=vis(0,2.5,12.)*(1.-smoothstep(.35,.9,H/H0));
 if(v>0.){vec2 f=lat(0,uv);f+=.16*vec2(ln(f,B[0],0,31)-.5,ln(f,B[0],0,32)-.5);ivec2 b;vec4 c=vor(f,B[0],30,.85,b);vec2 z=h2(b,33);float e=smoothstep(0.,.16,c.y);float lift=dot(c.zw,vec2(cos(z.x*6.3),sin(z.x*6.3)));float z0=(e*.16+lift*.20*e);float pore=step(.80,z.y)*smoothstep(.30,.16,length(c.zw*vec2(1.,2.2)));
  z0=mix(z0,-.10+.10*ln(f*6.,B[0]*6,0,34),pore);h+=z0/Z[0]*v*deep(0);if(FULL){m.c=mix(m.c,m.c*mix(.45,.82+.45*z.x,e),v*.8);m.c=mix(m.c,TINT*.8+vec3(.07,.045,.02),pore*v*.8);m.ao*=mix(1.,.45+.55*e,v);}}
 /* cork cells: dead and empty, like a honeycomb */
 v=vis(1,2.5,11.);
 if(v>0.){vec2 f=lat(1,uv);f+=.10*vec2(ln(f,B[1],0,35)-.5,ln(f,B[1],0,36)-.5);ivec2 b;vec4 c=vor(f,B[1],37,.62,b);vec2 z=h2(b,38);float w=smoothstep(.13,.075,c.y);bool lid=z.x>.74;float dz=lid?-.12:-.72;float fl=dz+.05*ln(f*3.,B[1]*3,0,39);
  float z0=mix(fl,.0,w);h+=z0/Z[1]*v*deep(1);if(FULL){vec3 wc=TINT*1.15+vec3(.20,.13,.055),ic=lid?TINT*.8+vec3(.10,.06,.025):TINT*.30+vec3(.05,.025,.008);float rim=smoothstep(.0,.42,c.y);m.c=mix(m.c,mix(ic*(lid?1.:.55+.9*(1.-rim)),wc*(.8+.4*z.y),w),v*.96);m.ao*=mix(1.,mix(lid?.8:.55+.3*(1.-rim),1.,w),v);m.sp=mix(m.sp,.2,v);m.gl=mix(m.gl,.35,v);}}
 sheets_(2,uv,vec3(.30,.19,.085),vec3(.60,.43,.22),4.,16.,h,m);
 fibres(3,4,uv,vec3(.50,.40,.24),vec3(.74,.64,.44),3.,13.,h,m);
 mol(MK,uv,h,m);return h;}
`;
// ---- cut wood, looking along the trunk: vessels and fibres cut across
const WOOD = `
#define EXPO 1.5
vec3 IRID(vec3 n,float nh,vec2 uv,vec3 V){return vec3(1.)*pow(nh,30.);}
float map(vec2 uv,inout Mt m){float h=grain(uv)*.25;if(FULL){m.c=own(uv);m.e=vec3(0);m.sp=.12;m.gl=.25;m.ir=0.;m.ao=1.;m.a=1.;}
 float big=0.,v=vis(0,2.5,12.)*(1.-smoothstep(.35,.9,H/H0)),vc=vis(1,2.5,11.);float br=0.;
 { vec2 f=lat(0,uv);ivec2 b;vec4 c=vor(f,B[0],41,.7,b);vec2 z=h2(b,42);float r=.20+.16*z.x;big=z.y>.22?smoothstep(r+.02,r-.01,c.x):0.;br=z.y>.22?smoothstep(r+.07,r+.02,c.x)*(1.-big):0.;
   if(v>0.){h+=-big*.55/Z[0]*v*deep(0);if(FULL){m.c=mix(m.c,m.c*mix(1.,.20,big),v);m.c=mix(m.c,m.c*1.35,br*v);m.ao*=mix(1.,.5,big*v);}}}
 if(vc>0.){vec2 f=lat(1,uv);ivec2 b;vec4 c=vor(f,B[1],44,.5,b);vec2 z=h2(b,45);float ray=step(float(b.x-((b.x>=0?b.x:b.x-10)/11)*11),.5);float t=mix(.20,.34,z.x)*(1.-.35*ray);float w=max(smoothstep(t+.05,t-.01,c.y),br);w*=1.-big;float mid=smoothstep(.045,.02,c.y)*w;
  float z0=mix(-.8,0.,w)-mid*.04;h+=z0/Z[1]*vc*deep(1);if(FULL){vec3 wc=mix(TINT*1.1+vec3(.16,.11,.05),TINT*.7+vec3(.06,.03,.01),mid);float rim=smoothstep(t,t+.3,c.y);m.c=mix(m.c,mix(TINT*(.34-.26*rim),wc*(.85+.3*z.y),w),vc*.96);m.ao*=mix(1.,mix(.55,1.,w),vc);m.sp=mix(m.sp,.22,vc);}}
 sheets_(2,uv,vec3(.42,.29,.14),vec3(.68,.52,.30),4.,16.,h,m);
 fibres(3,4,uv,vec3(.52,.42,.25),vec3(.76,.66,.46),3.,13.,h,m);
 mol(MK,uv,h,m);return h;}
`;
// ---- mushrooms: a felt of threads
const FUNGUS = `
#define EXPO 1.45
vec3 IRID(vec3 n,float nh,vec2 uv,vec3 V){return vec3(1.)*pow(nh,30.);}
void thread(int k,int s,vec2 uv,float lift,float v,inout float z,inout vec3 c,inout float ao){vec2 f=lat(k,uv);float wv=.9*(ln(f,B[k],2,s)-.5)*4.*.55+.25*sin(ph(f.x,B[k].x,3));f.y+=wv;float r=floor(f.y);int y=B[k].y+int(r);float q=h1(ivec2(y,(B[k].x+int(floor(f.x+4.*h1(ivec2(y,1),s))))>>3),s+1);if(q<.34)return;float t=(f.y-r-.5)/(.30+.14*q);float a=1.-t*t;if(a<=0.)return;a=sqrt(a);float sep=smoothstep(.10,.03,abs(fract(f.x*.13+h1(ivec2(y,9),s))-.5)*7.);float hh=lift+a*.44;if(hh>z){z=hh;c=(TINT*(.7+.6*q)+vec3(.06,.05,.035))*(1.-.45*sep);ao=.42+.58*a;}}
float map(vec2 uv,inout Mt m){float h=grain(uv)*.2;if(FULL){m.c=own(uv);m.e=TINT*.06;m.sp=.2;m.gl=.4;m.ir=0.;m.ao=1.;m.a=1.;}
 float v=vis(0,2.5,10.);
 if(v>0.){float z=-.9,ao=.3;vec3 c=TINT*.25;thread(1,52,uv,-.55,v,z,c,ao);thread(2,55,uv,-.25,v,z,c,ao);thread(0,58,uv,.05,v,z,c,ao);h+=z/Z[0]*v*deep(0);if(FULL){m.c=mix(m.c,c,v*.96);m.ao*=mix(1.,ao,v);m.e*=1.-v;}}
 sheets_(3,uv,TINT*.5+vec3(.16,.13,.08),TINT*.4+vec3(.40,.35,.25),4.,16.,h,m);
 fibres(4,5,uv,TINT*.3+vec3(.38,.33,.22),TINT*.2+vec3(.62,.58,.46),3.,13.,h,m);
 mol(MK,uv,h,m);return h;}
`;

// ---- atoms, in ångström: x, y, height, element
const H_ = 0, C_ = 1, N_ = 2, O_ = 3, MG = 4, rad = Math.PI / 180;
const ring = (cx, cy, r, els, a0, z) => els.map((e, i) => { const a = (a0 + (i * 360) / els.length) * rad; return [cx + r * Math.cos(a), cy + r * Math.sin(a), z + (i % 2 ? 0.35 : -0.1), e]; });
const cellulose = [...ring(2.6, 3.1, 1.45, [C_, O_, C_, C_, C_, C_], 0, 0), [5.2, 3.6, 0.3, O_], [1.5, 5.35, 0.4, C_], [2.5, 6, 0.7, O_], [1, 0.9, 0.5, O_], [3.9, 0.75, 0.5, O_], ...ring(7.8, 3.1, 1.45, [C_, C_, C_, C_, O_, C_], 0, 0.1), [10.4, 2.6, 0.3, O_], [6.7, 5.2, 0.4, O_], [8.9, 5.3, 0.5, C_], [8.7, 0.8, 0.5, O_], [9.3, 6.5, 0.8, O_], [3, 3.1, 1.35, H_], [7.5, 3.3, 1.4, H_], [1.8, 4.1, 1.2, H_], [8.4, 2.2, 1.3, H_], [0.6, 5.7, 1, H_], [9.9, 4.9, 1, H_]];
const chitin = [...ring(2.6, 3.1, 1.45, [C_, O_, C_, C_, C_, C_], 0, 0), [5.2, 3.6, 0.3, O_], [1.5, 5.35, 0.4, C_], [2.5, 6, 0.7, O_], [1, 0.9, 0.5, O_], [3.9, 0.75, 0.5, N_], [5.2, 0.6, 0.3, C_], [5.9, 1.6, 0.8, O_], ...ring(7.8, 3.1, 1.45, [C_, C_, C_, C_, O_, C_], 0, 0.1), [10.4, 2.6, 0.3, O_], [6.7, 5.2, 0.4, N_], [8.9, 5.3, 0.5, O_], [8.7, 0.8, 0.5, C_], [9.6, 0.1, 0.8, O_], [3, 3.1, 1.35, H_], [7.5, 3.3, 1.4, H_], [1.8, 4.1, 1.2, H_], [8.4, 2.2, 1.3, H_]];
const porphyrin = (() => { const a = [[7.1, 7.1, 0.5, MG]], P = (r, d, z, e) => a.push([7.1 + r * Math.cos(d * rad), 7.1 + r * Math.sin(d * rad), z, e]); for (let q = 0; q < 4; q++) { const d = q * 90; P(2.05, d, 0.2, N_); P(3, d - 22, 0.05, C_); P(3, d + 22, 0.05, C_); P(4.2, d - 9.5, 0.1, C_); P(4.2, d + 9.5, 0.1, C_); P(3.45, d + 45, 0.1, C_); } P(5.6, 12, 0.3, C_); P(5.7, 102, 0.3, C_); P(5.8, 168, 0.4, O_); P(5.6, 192, 0.4, C_); P(5.7, 282, 0.4, O_); P(5.6, 258, 0.3, C_); P(5.6, 348, 0.2, C_); return a; })();
const chain = (z, y0, x0) => [0, 1, 2, 3].flatMap((i) => { const x = x0 + i * 1.27, y = y0 + (i % 2 ? 0.44 : -0.44), s = i % 2 ? 1 : -1; return [[x, y, z, C_], [x, y + s * 0.75, z + 0.75, H_], [x, y + s * 0.95, z - 0.5, H_]]; }); // wax: a long zigzag of CH2
const wax = [...chain(0.2, 1.3, 0.5), ...chain(-0.5, 5.2, 1.1)];
const carotene = [...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => [0.6 + i * 1.22, 2.6 + (i % 2 ? 0.36 : -0.36), 0.1, C_]), [3.04, 0.8, 0.3, C_], [6.7, 4.4, 0.3, C_], [0.6, 1.2, 0.3, H_], [1.82, 4, 0.3, H_], [4.26, 4, 0.3, H_], [5.48, 1.2, 0.3, H_], [7.92, 1.2, 0.3, H_], [9.14, 4, 0.3, H_], [2.2, 0.4, 0.8, H_], [3.9, 0.4, 0.8, H_], [5.9, 4.9, 0.8, H_], [7.5, 4.9, 0.8, H_]];

// ---- the worlds: lattice sizes in units of u metres; levels as half the picture's height in metres
const ATOMS = (t) => ({ h: 9e-10, n: 'Atoms', t }), LAST = [{ h: 1.3e-10, n: 'Inside an atom', t: 'Dots mark where electrons are likely to be. The nucleus is drawn far too big: to scale you could not see it.' }, { h: 4e-12, n: 'Empty space', t: 'Atoms are nearly all empty. Keep going: the speck of light is your plant.' }];
const WALL = [{ h: 6e-6, n: 'Wall layers', t: 'The wall of one cell, laid down a thin coat at a time.' }, { h: 1.1e-7, n: 'Cellulose fibres', t: 'Cables about 20 nanometres wide, crossing in layers. Weight for weight they are as strong as steel.' }, { h: 4e-9, n: 'Cellulose', t: 'Sugar rings joined into long chains. It is the most common molecule made by living things.' }, ATOMS('Grey is carbon, red oxygen and white hydrogen.'), ...LAST];
const LEAFY = [{ h: 3.4e-5, n: 'Chloroplasts', t: 'Green discs about 6 microns wide. All the green in the plant is in here.' }, { h: 6e-6, n: 'Thylakoid stacks', t: 'Discs of membrane piled like coins. Light is caught on them.' }, { h: 2.2e-7, n: 'Light-harvesting proteins', t: 'Protein clusters packed across the membrane, each holding dozens of chlorophylls.' }, { h: 1.4e-8, n: 'Chlorophyll', t: 'A ring with one magnesium atom, in green, at its centre. This is the part that absorbs light.' }, ATOMS('Green is magnesium, blue nitrogen, grey carbon and red oxygen.'), ...LAST];
const deepLeaf = [{ s: [1.45e-4, 1.45e-4], snap: [10, 0.3] }, { s: [1.35e-5, 1.2e-5], row: 14 }, { s: [3.6e-7, 3.6e-7] }, { s: [1, 1] }];
const skin = { h: 9e-4, n: 'Skin cells', t: 'Cells lock together like jigsaw pieces. The lipped slits are pores that let carbon dioxide in.' };
const waxy = [{ h: 6e-6, n: 'Wax', t: 'Tiny plates of wax stand up from the skin. They keep water in and make rain roll off.' }, { h: 1.1e-7, n: 'Wax layers', t: 'Each plate is a pile of sheets a few molecules thick.' }, { h: 4e-9, n: 'Wax molecules', t: 'Long zigzags of carbon lying side by side, with nothing for water to hold on to.' }, ATOMS('Grey is carbon and white is hydrogen.'), ...LAST];
const MOL = { leaf: [porphyrin, [14.2, 14.2], 0], wax: [wax, [5.08, 7.8], 12], cell: [cellulose, [10.4, 7.8], 20], chit: [chitin, [10.4, 7.8], 20], car: [carotene, [9.76, 5.6], 8] };
export const WORLDS = {
  leaf: { glsl: LEAF, mol: 'leaf', lat: [{ s: [0.047, 0.047], r: 17 }, { s: [0.0115, 0.0115], r: 41 }, { s: [0.001, 0.001], r: 28 }, ...deepLeaf], lv: [{ h: 9, n: 'Leaf', t: 'The leaf you tapped.' }, { h: 7e-3, n: 'Vein network', t: 'Veins split into smaller and smaller loops, so no cell is far from water.' }, skin, ...LEAFY] },
  blade: { glsl: LEAF, def: '#define ROW', mol: 'leaf', lat: [{ s: [0.009, 0.009] }, { s: [0.0115, 0.0115] }, { s: [0.0006, 0.0026] }, ...deepLeaf], lv: [{ h: 9, n: 'Blade', t: 'The blade you tapped. Its veins run side by side instead of branching.' }, { ...skin, t: 'Long cells in rows, with the breathing pores lined up between them.' }, ...LEAFY] },
  autumn: { glsl: LEAF, mol: 'car', lat: [{ s: [0.047, 0.047], r: 17 }, { s: [0.0115, 0.0115], r: 41 }, { s: [0.001, 0.001], r: 28 }, ...deepLeaf], lv: [{ h: 9, n: 'Turning leaf', t: 'The leaf you tapped. Its green is being taken apart and stored for spring.' }, { h: 7e-3, n: 'Vein network', t: 'The last sugar and minerals leave through these veins.' }, skin, { h: 3.4e-5, n: 'Old chloroplasts', t: 'With the chlorophyll gone, the yellow and orange that was always there shows.' }, { h: 6e-6, n: 'Membranes', t: 'What is left of the stacks that caught light.' }, { h: 2.2e-7, n: 'Proteins', t: 'Clusters in the membrane, one by one broken up for their nitrogen.' }, { h: 1.4e-8, n: 'Carotene', t: 'A long chain of carbon. It soaks up blue light, so it looks orange.' }, ATOMS('Grey is carbon and white is hydrogen.'), ...LAST] },
  petal: { glsl: PETAL, mol: 'wax', lat: [{ s: [7e-4, 7e-4] }, { s: [9e-6, 9e-6], r: 25 }, { s: [2.5e-7, 2.5e-7], r: 40 }, { s: [1, 1] }], lv: [{ h: 9, n: 'Petal', t: 'The petal you tapped.' }, { h: 9e-4, n: 'Petal cells', t: 'Each cell is a tiny cone. Cones catch light from the side, which makes the colour rich, and give a bee something to grip.' }, { h: 5e-5, n: 'Ridges', t: 'Fine folds run down every cone.' }, ...waxy] },
  fruit: { glsl: PETAL, def: '#define FLAT', mol: 'wax', lat: [{ s: [9e-4, 9e-4] }, { s: [9e-6, 9e-6], r: 25 }, { s: [2.5e-7, 2.5e-7], r: 40 }, { s: [1, 1] }], lv: [{ h: 9, n: 'Skin', t: 'The skin you tapped.' }, { h: 1e-3, n: 'Skin cells', t: 'One tight layer of cells holds everything in.' }, ...waxy] },
  bark: { glsl: BARK, mol: 'cell', lat: [{ s: [0.022, 0.045] }, { s: [8e-4, 6.2e-4] }, { s: [1.5e-5, 1.5e-5], r: 20 }, { s: [5e-7, 5e-7], r: 15 }, { s: [5e-7, 5e-7], r: 78 }, { s: [1, 1] }], lv: [{ h: 9, n: 'Bark', t: 'The bark you tapped.' }, { h: 8e-3, n: 'Crust', t: 'Dead layers pushed outward and split as the wood inside grew. Loose, rough spots let air in.' }, { h: 7e-4, n: 'Cork cells', t: 'Empty boxes of air, sealed with wax. They keep out fire, frost and insects. These were the first cells ever named, in 1665.' }, ...WALL] },
  wood: { glsl: WOOD, mol: 'cell', lat: [{ s: [0.0085, 0.0085] }, { s: [6e-4, 6e-4] }, { s: [1.5e-5, 1.5e-5], r: 20 }, { s: [5e-7, 5e-7], r: 15 }, { s: [5e-7, 5e-7], r: 78 }, { s: [1, 1] }], lv: [{ h: 9, n: 'Cut wood', t: 'The cut you tapped.' }, { h: 5e-3, n: 'Water pipes', t: 'The big holes are pipes that carry water from the roots to the leaves.' }, { h: 5e-4, n: 'Wood fibres', t: 'Thick-walled tubes, seen end on. They hold the tree up.' }, ...WALL] },
  fungus: { glsl: FUNGUS, mol: 'chit', lat: [{ s: [1.6e-4, 1.6e-4], r: 12 }, { s: [1.6e-4, 1.6e-4], r: 74 }, { s: [1.6e-4, 1.6e-4], r: 131 }, { s: [9e-6, 9e-6], r: 20 }, { s: [5e-7, 5e-7], r: 15 }, { s: [5e-7, 5e-7], r: 78 }, { s: [1, 1] }], lv: [{ h: 9, n: 'Mushroom', t: 'The mushroom you tapped.' }, { h: 3e-4, n: 'Threads', t: 'A mushroom is threads all the way through, each one a few microns wide and split into cells by thin walls.' }, { h: 5e-6, n: 'Thread wall', t: 'The coat of one thread, in layers.' }, { h: 1.1e-7, n: 'Chitin fibres', t: 'The same stuff as a beetle’s shell. No plant makes it.' }, { h: 4e-9, n: 'Chitin', t: 'Sugar rings in a chain, each carrying a nitrogen.' }, ATOMS('Blue is nitrogen, grey carbon, red oxygen and white hydrogen.'), ...LAST] },
};
WORLDS.stem = { ...WORLDS.blade, lat: [...WORLDS.blade.lat], lv: [{ h: 9, n: 'Stem', t: 'The stem you tapped. Inside run the pipes that join root and leaf.' }, ...WORLDS.blade.lv.slice(1)] };
WORLDS.algae = { ...WORLDS.leaf, def: '#define NOVEIN', lat: [...WORLDS.leaf.lat], lv: [{ h: 9, n: 'Frond', t: 'The frond you tapped.' }, { h: 1.2e-3, n: 'Surface cells', t: 'No breathing pores: it takes what it needs straight from the sea.' }, { h: 3.4e-5, n: 'Chloroplasts', t: 'Discs a few microns wide that catch light, even the dim blue light under water.' }, ...LEAFY.slice(1)] };
WORLDS.lichen = { ...WORLDS.fungus, lat: [...WORLDS.fungus.lat], lv: [{ h: 9, n: 'Lichen', t: 'The lichen you tapped. It is a fungus that farms algae.' }, { h: 3e-4, n: 'Threads', t: 'Most of a lichen is fungus threads, woven into a skin that shelters the algae below.' }, ...WORLDS.fungus.lv.slice(2)] };
export const U = 0.04; // metres in one unit
for (const w of Object.values(WORLDS)) { const [atoms, cell, r] = MOL[w.mol], k = w.lat[w.lat.length - 1] = { s: cell.map((c) => (c * 1e-10) / U), r }; w.atoms = atoms; w.cell = cell; w.mk = w.lat.length - 1; w.src = () => COMMON.replace('//DEF', `#define MK ${w.mk}\n#define LAY2 vec2(.5,.37)\n${w.def || ''}`) + w.glsl + TAIL; void k; }

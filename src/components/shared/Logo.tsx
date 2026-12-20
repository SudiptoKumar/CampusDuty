export default function Logo({size=40,wordmark=false}:{size?:number;wordmark?:boolean}){
 return <span className="inline-flex items-center gap-2.5"><img src="/logo.svg" width={size} height={size} alt="Campus Duty" className="rounded-[22%] shrink-0"/>{wordmark&&<span className="leading-tight"><span className="block font-display font-bold text-[17px]">Campus Duty</span><span className="block text-xs opacity-70">Student planner</span></span>}</span>
}

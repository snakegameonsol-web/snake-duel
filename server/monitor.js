"use strict";
async function check(){
 const response=await fetch(new URL("/health",process.argv[2]||"http://127.0.0.1:10000"),{signal:AbortSignal.timeout(90000)});
 const state=await response.json();
 console.log(new Date().toISOString(),state);
 if(!response.ok||state.status!=="ok"||state.integrity!=="balanced"||Date.now()-state.lastCheck>120000||state.errors>0)throw Error("Review server logs and reconciliation.");
}
check().catch(error=>{console.error(error.message);process.exitCode=1});

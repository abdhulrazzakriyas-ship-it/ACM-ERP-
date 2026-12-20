@echo off
cd /d "%~dp0"
start "" http://127.0.0.1:8080
node -e "const http=require('http'),fs=require('fs'),path=require('path'),m={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml'};http.createServer((req,res)=>{const u=(req.url||'/').split('?')[0];let f=path.join(process.cwd(),u==='/'?'index.html':u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory())f=path.join(process.cwd(),'index.html');res.writeHead(200,{'Content-Type':m[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(res);}).listen(8080,'127.0.0.1',()=>console.log('ATASO Cheque ERP running at http://127.0.0.1:8080 (Keep this window open)'));"

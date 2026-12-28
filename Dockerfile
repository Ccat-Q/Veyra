FROM node:24-bookworm-slim
WORKDIR /app
COPY offline.cjs engine.cjs telemetry.cjs bridge.cjs standalone.cjs native.cjs tasks.cjs session-store.cjs ./
COPY viewer/ ./viewer/
COPY console/ ./console/
ENV NODE_ENV=production VEYRA_LISTEN=0.0.0.0
USER node
EXPOSE 19082 19085
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:19082/ready',{redirect:'error'}).then(async r=>{if(r.status!==200||await r.text()!=='ok')process.exit(1)}).catch(()=>process.exit(1))"]
ENTRYPOINT ["node", "standalone.cjs"]
CMD ["/config/veyra.json"]

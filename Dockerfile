FROM node:20-slim
# 建置期備妥執行元件（啟動零等待）
WORKDIR /app
COPY package.json LICENSE README.md ./
COPY lib ./lib
COPY web ./web
COPY server.cjs ting-export.cjs ./
RUN node lib/setup-runtime.cjs \
 && cp /root/.ting-export/runtime.node /app/vendor-core.node \
 && chmod 644 /app/vendor-core.node
ENV TING_RUNTIME=/app/vendor-core.node \
    NODE_ENV=production \
    PORT=8787
EXPOSE 8787
CMD ["node", "server.cjs"]

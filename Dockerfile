FROM node:20-slim
WORKDIR /app
COPY package.json LICENSE README.md ./
COPY lib ./lib
COPY docs ./docs
COPY server.cjs ting-export.cjs relay-cli.cjs bin.cjs ./
ENV NODE_ENV=production \
    PORT=8787
EXPOSE 8787
CMD ["node", "server.cjs"]

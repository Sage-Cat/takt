# TAKT - Docker Environment
# So let's see if we can do that.

FROM node:24-alpine

WORKDIR /app

# All files in the container should be kept by the node user
RUN chown node:node /app
USER node

# & Copy Dependencies first to use the cache
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci

# Copy source code
COPY --chown=node:node . .

# Build
RUN npm run build

# Test execution
CMD ["npm", "run", "test"]

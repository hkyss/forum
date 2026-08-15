FROM php:8.5-fpm-alpine

RUN apk add --no-cache \
    bash \
    curl \
    git \
    icu-dev \
    libpq-dev \
    libzip-dev \
    unzip \
  && docker-php-ext-install intl pdo_mysql pdo_pgsql zip

COPY --from=composer:2 /usr/bin/composer /usr/bin/composer

# How this runtime starts is the preset's business: compose runs
# apps/.stack/start-app and apps/.stack/start-worker, which the preset ships.
WORKDIR /workspace

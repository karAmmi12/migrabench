# Legacy de la pile fournie (#311, spec 07, « La pile fournie ») : construit
# depuis la copie expurgée, jamais depuis fixtures/legacy-app. Le contexte est
# un dossier temporaire écrit par runner/provided-stack/context.ts. Images de
# base épinglées par empreinte, relevées le 15/12 (`docker image inspect`).
FROM maven:3.9.16-eclipse-temurin-8@sha256:0f402712b7a469189cfea5ec69cdcadcb32b22aaf1ea62777ab925c3d8470175 AS build
WORKDIR /build
COPY legacy-app/pom.xml pom.xml
RUN --mount=type=cache,id=provided-stack-maven,target=/root/.m2/repository,sharing=locked \
    mvn -B -q dependency:go-offline
COPY legacy-app/src src
RUN --mount=type=cache,id=provided-stack-maven,target=/root/.m2/repository,sharing=locked \
    mvn -B -q package

FROM tomcat:9.0.124-jdk8-temurin@sha256:3b38f01c84efb4c1871af3cb85eefae1a5e938a198a6c206e2e1ea6da58f6b34
RUN rm -rf /usr/local/tomcat/webapps/*
COPY tomcat-users.xml /usr/local/tomcat/conf/tomcat-users.xml
COPY --from=build /build/target/ROOT.war /usr/local/tomcat/webapps/ROOT.war
# API interne sur 8081, sur toutes les adresses du seul réseau du run.
RUN sed -i 's|<Connector port="8080" protocol="HTTP/1.1"|<Connector port="8081" protocol="HTTP/1.1" connectionTimeout="20000" maxParameterCount="1000" />\n    &|' conf/server.xml \
 && grep -q '<Connector port="8081" protocol="HTTP/1.1"' conf/server.xml
# Journal d'accès de la pile : 8080 et 8081, vers /var/log/acces, monté depuis
# l'hôte dans ce seul conteneur.
ENV UMASK=0022
COPY rewrite.config conf/Catalina/localhost/rewrite.config
COPY access-log-valve.xml /tmp/access-log-valve.xml
RUN sed -i '/<\/Host>/e cat /tmp/access-log-valve.xml' conf/server.xml \
 && rm /tmp/access-log-valve.xml \
 && grep -q 'directory="/var/log/acces"' conf/server.xml
EXPOSE 8080 8081

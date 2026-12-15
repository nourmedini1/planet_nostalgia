FROM eclipse-temurin:25-jdk-alpine AS build
WORKDIR /app
COPY spring-api/api/.mvn .mvn
COPY spring-api/api/mvnw .
COPY spring-api/api/pom.xml .
COPY spring-api/api/src ./src
RUN chmod +x mvnw && ./mvnw clean package -DskipTests

FROM eclipse-temurin:25-jre
WORKDIR /app
COPY --from=build /app/target/*.jar app.jar
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "app.jar"]